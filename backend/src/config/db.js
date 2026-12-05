const mongoose = require('mongoose');
const logger = require('./logger');

const isSrvLookupError = (error) => {
  const msg = `${error?.message || ''} ${error?.cause?.message || ''}`.toLowerCase();
  return msg.includes('querysrv econnrefused') || msg.includes('querysrv');
};

const getDirectFallbackUri = () => {
  const directUri = process.env.MONGO_URI_DIRECT || process.env.MONGO_URI_FALLBACK;
  return directUri && directUri.trim().length ? directUri.trim() : null;
};

const connectWithUri = async (uri) => mongoose.connect(uri, {
  serverSelectionTimeoutMS: 10000,
});

// If the URI has no database name (e.g. "...mongodb.net:27017/?ssl=true"),
// Mongoose silently connects to the "test" database. Force a stable default.
const ensureDatabaseName = (uri) => {
  const defaultDb = process.env.MONGO_DB_NAME || 'devtrack';
  try {
    const parsed = new URL(uri);
    const pathname = (parsed.pathname || '').replace(/^\//, '');
    if (!pathname) {
      parsed.pathname = `/${defaultDb}`;
      return parsed.toString();
    }
    return uri;
  } catch (_) {
    return uri;
  }
};

const connectDB = async () => {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    logger.error('❌ MONGO_URI is missing in environment variables.');
    process.exit(1);
    return;
  }

  const resolvedUri = ensureDatabaseName(mongoUri);
  if (resolvedUri !== mongoUri) {
    logger.warn('⚠️ MONGO_URI has no database name. Using default database "devtrack".');
  }

  try {
    const conn = await connectWithUri(resolvedUri);
    logger.info(`✅ MongoDB Connected: ${conn.connection.host}/${conn.connection.name}`);
  } catch (error) {
    if (mongoUri.startsWith('mongodb+srv://') && isSrvLookupError(error)) {
      const fallbackUri = getDirectFallbackUri();
      if (fallbackUri) {
        try {
          logger.warn('⚠️ SRV DNS lookup failed. Trying MONGO_URI_DIRECT fallback...');
          const conn = await connectWithUri(ensureDatabaseName(fallbackUri));
          logger.info(`✅ MongoDB Connected via direct URI fallback: ${conn.connection.host}/${conn.connection.name}`);
          return;
        } catch (fallbackError) {
          logger.error(`❌ MongoDB fallback connection failed: ${fallbackError.message}`);
        }
      } else {
        logger.error('❌ SRV DNS lookup failed and MONGO_URI_DIRECT is not configured.');
        logger.error('Set MONGO_URI_DIRECT to Atlas direct mongodb:// URI and restart backend.');
      }
    }

    logger.error(`❌ MongoDB Connection Error: ${error.message}`);
    process.exit(1);
  }
};

mongoose.connection.on('disconnected', () => {
  logger.warn('MongoDB disconnected. Attempting to reconnect...');
});

mongoose.connection.on('reconnected', () => {
  logger.info('MongoDB reconnected.');
});

module.exports = connectDB;

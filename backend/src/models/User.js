const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const PLACEHOLDER_SECRETS = new Set(['', 'your_jwt_secret_here', 'secret', 'changeme']);

// Resolve the JWT secret once. A placeholder/missing secret would make every
// issued token invalid on the next request, so fall back to a stable local value.
let cachedJwtSecret = null;
const getJwtSecret = () => {
  if (cachedJwtSecret) return cachedJwtSecret;
  const configured = (process.env.JWT_SECRET || '').trim();
  if (!PLACEHOLDER_SECRETS.has(configured.toLowerCase()) && configured.length >= 16) {
    cachedJwtSecret = configured;
    return cachedJwtSecret;
  }
  cachedJwtSecret = require('crypto').createHash('sha256')
    .update(`devtrack-local-${process.env.MONGO_URI || 'default'}`)
    .digest('hex');
  // eslint-disable-next-line no-console
  console.warn('[auth] JWT_SECRET is missing or a placeholder. Using a derived local secret — set a strong JWT_SECRET in .env for production.');
  return cachedJwtSecret;
};

const UserSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      maxlength: [100, 'Name cannot exceed 100 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email'],
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [6, 'Password must be at least 6 characters'],
      select: false,
    },
    role: {
      type: String,
      enum: ['manager', 'scrum_master', 'admin'],
      default: 'manager',
    },
    avatar: {
      type: String,
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    jiraApiToken: {
      type: String,
      select: false,
    },
    jiraEmail: {
      type: String,
    },
    jiraDomain: {
      type: String,
    },
    githubToken: {
      type: String,
      select: false,
    },
    githubUsername: {
      type: String,
    },
    githubSelectedRepo: {
      type: String,
      trim: true,
    },
    lastLogin: {
      type: Date,
    },
    resetPasswordToken: String,
    resetPasswordExpire: Date,
    // Email OTP verification
    isEmailVerified: { type: Boolean, default: false },
    emailOTP: String,
    emailOTPExpire: Date,
  },
  {
    timestamps: true,
  }
);

// Hash password before saving
UserSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  const salt = await bcrypt.genSalt(12);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

// Compare password
UserSchema.methods.matchPassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

// Generate JWT
UserSchema.methods.getSignedJwtToken = function () {
  return jwt.sign({ id: this._id, role: this.role }, getJwtSecret(), {
    expiresIn: process.env.JWT_EXPIRE || '7d',
  });
};

module.exports = mongoose.model('User', UserSchema);
module.exports.getJwtSecret = getJwtSecret;

var crypto = require('crypto');
var config = require('../config');

function authorized(req) {
  var provided = req.get ? req.get('x-admin-key') : req.headers && req.headers['x-admin-key'];
  if (typeof provided !== 'string') return false;

  var providedBuffer = Buffer.from(provided, 'utf8');
  var expectedBuffer = Buffer.from(config.adminKey, 'utf8');
  return providedBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(providedBuffer, expectedBuffer);
}

exports.requireAdmin = function (req, res, next) {
  if (!authorized(req)) {
    return res.status(401).json({ error: 'Admin authorization required' });
  }
  next();
};

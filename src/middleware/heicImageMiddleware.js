const fs = require('fs/promises');
const path = require('path');
const convert = require('heic-convert');
const config = require('../config/env');

const uploadRoot = path.resolve(config.upload.dir);

async function heicImageMiddleware(req, res, next) {
  const extension = path.extname(req.params.filename || '').toLowerCase();
  if (extension !== '.heic' && extension !== '.heif') return next();

  const sourcePath = path.resolve(uploadRoot, req.params.folder, req.params.filename);
  const relativePath = path.relative(uploadRoot, sourcePath);
  if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) return res.sendStatus(404);

  const jpegCachePath = `${sourcePath}.jpg`;
  let sourceStats;
  try {
    sourceStats = await fs.stat(sourcePath);
  } catch (err) {
    if (err.code === 'ENOENT') return res.sendStatus(404);
    return next(err);
  }

  let cachedStats = null;
  try {
    cachedStats = await fs.stat(jpegCachePath);
  } catch (err) {
    if (err.code !== 'ENOENT') return next(err);
  }

  let jpeg;
  if (cachedStats && cachedStats.mtimeMs >= sourceStats.mtimeMs) {
    try {
      jpeg = await fs.readFile(jpegCachePath);
    } catch (err) {
      return next(err);
    }
  } else {
    let source;
    try {
      source = await fs.readFile(sourcePath);
    } catch (err) {
      return next(err);
    }
    try {
      jpeg = await convert({ buffer: source, format: 'JPEG', quality: 0.9 });
    } catch (err) {
      console.error('Failed to convert HEIC upload for display:', err);
      return res.status(422).json({ success: false, message: 'Unable to display this HEIC image' });
    }
    await fs.writeFile(jpegCachePath, jpeg).catch((cacheError) => {
      console.warn('Could not cache converted HEIC image:', cacheError.message);
    });
  }

  return res
    .type('image/jpeg')
    .set('Cache-Control', 'public, max-age=86400')
    .send(jpeg);
}

module.exports = heicImageMiddleware;

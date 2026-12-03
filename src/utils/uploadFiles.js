const fs = require('fs');
const path = require('path');
const config = require('../config/env');

async function removeUploadedFiles(folder, storedPaths) {
  const fileNames = [...new Set((storedPaths || [])
    .filter(Boolean)
    .map((storedPath) => path.basename(String(storedPath).replace(/\\/g, '/')))
    .filter((fileName) => fileName && fileName !== '.' && fileName !== '..'))];
  let firstFailure;

  await Promise.all(fileNames.map(async (fileName) => {
    const filePath = path.resolve(config.upload.dir, folder, fileName);
    try {
      await fs.promises.unlink(filePath);
    } catch (err) {
      if (err.code !== 'ENOENT') {
        console.error(`Failed to remove ${folder} file ${fileName}:`, err.message);
        if (!firstFailure) firstFailure = err;
      }
    }
  }));
  if (firstFailure) throw firstFailure;
}

module.exports = { removeUploadedFiles };

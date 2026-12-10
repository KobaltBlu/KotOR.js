/** Jest transform: an image or other file import becomes its file name (webpack gives a URL). */
const path = require('path');
module.exports = {
  process(_sourceText, sourcePath) {
    const name = JSON.stringify(path.basename(sourcePath));
    return { code: `module.exports = ${name}; module.exports.default = ${name};` };
  },
};

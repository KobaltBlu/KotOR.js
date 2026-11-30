/** Jest transform: a text file's contents become the module's default export (mirrors webpack asset/source). */
module.exports = {
  process(sourceText) {
    return {
      code: `const s = ${JSON.stringify(sourceText)}; module.exports = s; module.exports.default = s;`,
    };
  },
};

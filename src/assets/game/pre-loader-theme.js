// Themes the page's pre-loader for its game before anything paints.
// A file rather than an inline script: the desktop builds only run the app's own scripts.
if (new URLSearchParams(location.search).get('key') === 'tsl') {
  document.documentElement.dataset.game = 'tsl';
}

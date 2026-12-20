// Themes the page's pre-loader for its game before anything paints.
// A file rather than an inline script: the desktop builds only run the app's own scripts.
if (new URLSearchParams(location.search).get('key') === 'tsl') {
  document.documentElement.dataset.game = 'tsl';

  // Start on the TSL emblem's images now, so its world is ready when the app's loader appears.
  // The crack masks are fetched in CORS mode, so they're preloaded that way to share the download.
  var images = [['loader/tsl/energy.webp', false], ['loader/tsl/energy.webp', true]];
  for (var i = 1; i <= 7; i++) {
    images.push(['loader/tsl/plate-' + i + '.webp', false], ['loader/tsl/plate-' + i + '-fissure.png', true]);
  }
  images.forEach(function (image) {
    var link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'image';
    link.href = image[0];
    if (image[1]) link.crossOrigin = 'anonymous';
    document.head.appendChild(link);
  });
}

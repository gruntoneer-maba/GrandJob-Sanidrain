// Loaded before the app as a plain script. If the app's code can't load at all
// (so it never draws anything), show a message with a Try again button after
// 15 seconds instead of leaving a white screen.
(function () {
  setTimeout(function () {
    var app = document.getElementById('app');
    if (!app || app.children.length) return;
    app.innerHTML = '<main id="startFail" style="padding:32px 20px;text-align:center;font-family:system-ui,sans-serif">'
      + '<img src="img/icon.png" alt="" width="72" height="72" style="margin:24px auto 12px;display:block">'
      + '<h1 style="font-size:20px">GrandJob couldn’t open</h1>'
      + '<p style="color:#5B6661">Your surveys and jobs are safe on this device. Tap Try again. If it keeps happening, restart the phone.</p>'
      + '<p><button id="retryStart" style="font:inherit;font-weight:700;border:0;border-radius:10px;padding:12px 20px;background:#01306E;color:#fff">Try again</button></p></main>';
    document.getElementById('retryStart').onclick = function () { location.reload(); };
  }, 15000);
}());

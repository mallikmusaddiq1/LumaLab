window.LumaLab = window.LumaLab || {};

window.LumaLab.AndroidBridge = (function () {
  function init(callbacks) {
    const cap = window.Capacitor;
    if (!cap || !cap.isNativePlatform || !cap.isNativePlatform()) return;

    const plugins = cap.Plugins || {};
    const { App, StatusBar } = plugins;

    if (StatusBar) {
      StatusBar.setBackgroundColor({ color: '#09090b' }).catch(() => {});
      StatusBar.setStyle({ style: 'DARK' }).catch(() => {});
    }

    if (App) {
      let lastBack = 0;
      App.addListener('backButton', () => {
        if (callbacks && callbacks.onBack && callbacks.onBack()) {
          return;
        }
        const now = Date.now();
        if (now - lastBack < 1800) {
          App.exitApp();
        } else {
          lastBack = now;
        }
      });
    }
  }

  return { init };
})();

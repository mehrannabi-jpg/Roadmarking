// Android uses the existing HTTPS endpoint. The web app uses its own origin.
window.ROADMARKING_API_URL = window.Capacitor?.isNativePlatform?.()
  ? "https://87.107.190.44"
  : "";

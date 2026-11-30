/* =====================================================================
   CredPal Appraisal Hub - site configuration
   1. Deploy apps-script/Code.gs as a Web App (see README.md).
   2. Paste the Web App URL into API_URL below and commit.
   Leave API_URL empty to run the site in demo mode with sample data.
   ===================================================================== */

const CONFIG = {
  API_URL: 'https://script.google.com/macros/s/AKfycbyIks5S5413T7uqtARVmcYSFM2Al_l2gcx5c52EM99T-8WOvlHs-QOskm125gNX705q-Q/exec',                          // e.g. 'https://script.google.com/macros/s/XXXX/exec'
  LOGO_PATH: 'assets/credpal-logo.png', // upload your logo to /assets with this name
  REFRESH_SECONDS: 30,                  // how often the page re-reads the Google Sheet
  MAX_UPLOAD_MB: 10
};

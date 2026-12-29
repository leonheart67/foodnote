/* FoodNote — configuration de build : LOCAL (APK autonome Capacitor, potes).
 * Copié par-dessus 00-build-config.js lors du packaging APK (voir scripts/android/build-apk.sh).
 * Force le backend SQLite local : aucune dépendance serveur.
 */
window.FOODNOTE_BUILD = 'local';
window.FOODNOTE_IS_CAPACITOR = true;

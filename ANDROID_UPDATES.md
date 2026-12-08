# Android in-place updates

The application ID remains ir.roadmarking.app. The single Android build workflow restores the same private signing keystore from the repository Actions secret ROADMARKING_SIGNING_KEY_B64, sets an increasing versionCode using its run number, and verifies the APK signer and package identity before uploading the artifact roadmarking-android-update.

The secret must be configured by the repository owner before builds succeed. Keep a secure offline backup of the keystore. Never commit it, publish it as an artifact, or replace it for routine updates. This is a privately distributed debug-signed APK, not a Play Store release.

Older APKs generated on fresh runners used automatically generated debug signing keys. An APK signed with the new permanent key cannot replace an installation signed by a different key. Back up reports and payroll data before removing any older installation. Existing Excel exports are not a complete restorable database. No migration of old local data is guaranteed. Once installed with the permanent key, subsequent builds with the same key and nondecreasing versionCode can update it in place.

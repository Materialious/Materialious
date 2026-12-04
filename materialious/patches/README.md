# Dependency patches

`npm install` and `npm ci` apply these patches through `postinstall` using
`patch-package --error-on-fail`.

## @capawesome/capacitor-nodejs 0.2.0

Normalize native source paths and omit the linker-generated Build ID so the
Android JNI library is byte-identical across checkout directories.

## googlevideo 5.1.0

Keep redirect URLs and reload parameters out of the SABR adapter's default
logs. Review the patch when upgrading googlevideo.

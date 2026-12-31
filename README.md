# Bungkus

Tukar ZIP HTML/CSS/JS menjadi APK Android, sepenuhnya dalam browser. Tiada server, dan fail pengguna tidak dimuat naik ke mana-mana.

## Terbitkan di GitHub Pages

1. Cipta repositori baharu di GitHub (Public, jika anda menggunakan akaun percuma).
2. Muat naik **semua kandungan** folder ini. `index.html` mesti berada di akar repositori.
3. Pergi ke **Settings → Pages**. Pada *Source* pilih **Deploy from a branch**, kemudian `main` dan `/ (root)`, lalu **Save**.
4. Tunggu seminit dua. Laman tersedia di `https://NAMA-ANDA.github.io/NAMA-REPO/`.

GitHub Pages tidak dibenarkan untuk perniagaan online atau SaaS komersial. Untuk tujuan itu, hoskan fail yang sama di tempat lain. Laman mesti dibuka melalui HTTPS.

## Cuba di komputer sendiri

```
python3 -m http.server 8000
```

Buka `http://localhost:8000`. Membuka `index.html` dengan klik dua kali tidak akan berfungsi.

## Cara ia berfungsi

1. `js/project.js` membaca ZIP dan mencari `index.html`.
2. `js/axml.js` menukar nama, ID dan versi dalam manifest binari `assets/template.apk`.
3. `js/zip.js` menyusun semula APK, dan `js/sign.js` menandatanganinya (APK Signature Scheme v2).
4. `js/keystore.js` mencipta atau membuka keystore PKCS12.

Aplikasi yang terhasil menghidangkan fail melalui `https://appassets.androidplatform.net/` di dalam WebView, jadi modul ES, `fetch()`, `localStorage` dan laluan seperti `/css/app.css` berfungsi. Pautan ke laman lain dibuka dalam browser telefon.

## Pratonton laman

Tab **Laman** menjalankan projek dalam iframe sandbox (`js/preview.js` dan `js/preview-frame.js`), jadi kod laman tidak boleh membaca kata laluan atau keystore. Ia anggaran: `localStorage` hanya kekal sementara, dan laman yang menukar halaman melalui JavaScript mungkin tidak berfungsi walaupun ia berfungsi dalam APK. Had pratonton ialah 100 MB.

## Had semasa

- HTML/CSS/JS sahaja. Projek React, Vue atau Vite perlu `npm run build` dahulu, kemudian zip folder hasilnya.
- Projek hingga 300 MB selepas dinyahzip dan kira-kira 65,000 fail.
- Android 7 ke atas.
- Tiada kamera, mikrofon, GPS, notifikasi atau muat turun fail dari dalam aplikasi.
- Sumber `http://` disekat; gunakan `https://`.
- Menghasilkan APK sahaja. Google Play memerlukan AAB.
- Keystore mesti PKCS12 dengan kunci RSA.

## Pembangunan

GitHub Pages menyuruh browser menyimpan fail selama 10 minit. Selepas mengubah CSS, `js/main.js` atau logo, naikkan `?v=` dalam `index.html` supaya pelawat mendapat versi baharu.

Templat Android berada dalam `template/`. Selepas mengubahnya, jalankan `template/build.sh` untuk membina semula `assets/template.apk`.

`npm test` mengesahkan APK dengan `apksigner`, `zipalign` dan `aapt2`. Kedua-dua arahan perlu `ANDROID_HOME`, JDK 17+ dan build-tools 36.0.0.

`vendor/forge.min.js` ialah [node-forge](https://github.com/digitalbazaar/forge) 1.7.0; lesennya dalam `vendor/forge.LICENSE.txt`.

`vendor/oxanium.woff2` ialah fon [Oxanium](https://github.com/sevmeyer/oxanium); lesennya dalam `vendor/oxanium.LICENSE.txt`.

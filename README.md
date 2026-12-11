# UniThesis — BMI va Magistrlik Dissertatsiyalari Taqsimoti va Monitoring Tizimi

Oliy ta’lim muassasalarida bitiruv malakaviy ishlari (BMI) va magistrlik dissertatsiyalarini boshqarish, mavzularni taqsimlash, ilmiy rahbar yuklamalarini nazorat qilish, hujjat versiyalarini saqlash va bosqichma-bosqich monitoring yuritish uchun mo‘ljallangan **Admin va Ilmiy Rahbarlar Paneli** (hamda alohida **Talaba Portali** bilan umumiy Firebase infratuzilmasi).

**Texnologiyalar:** React 18, Vite 6, Tailwind CSS 3, Lucide React, Firebase Authentication, Cloud Firestore (named database), Firebase Storage, Firebase Cloud Functions v2.

---

## 1. O‘rnatish va mahalliy ishga tushirish

Talab: **Node.js 18+** (tavsiya: 20 LTS) va **npm**.

```bash
npm install
cp .env.example .env
# yoki firebase-applet-config.example.json asosida firebase-applet-config.json yarating
```

`.env` (yoki `firebase-applet-config.json`) ichiga umumiy Firebase loyihangiz konfiguratsiyasini kiriting:
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID` (`involuted-boulder-p4cnq`)
- `VITE_FIREBASE_STORAGE_BUCKET` (`involuted-boulder-p4cnq.firebasestorage.app`)
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_FIREBASE_FIRESTORE_DATABASE_ID` (`ai-studio-unithesismonitor-7aeb7b58-b5db-4e97-9384-a36218100cb8`)

Buyruqlar:

```bash
npm run dev       # http://localhost:3000 (Admin Panel)
npm run lint      # ESLint (firestore.rules + src/** + student-portal/src/**)
npm test          # Avtomatlashtirilgan biznes-mantiq va xavfsizlik testlari
npm run build     # Ishlab chiqarish (dist/) yig‘ilishi
```

Alohida Talaba Portali (`student-portal/`):
```bash
cd student-portal && npm install && npm run dev
```

---

## 2. Ko‘p Rolli Boshqaruv (Multi-Admin RBAC) va Birinchi Super Admin Sozlash

Tizim **hech qanday hardcode qilingan email manziliga bog‘lanmagan**. Istalgan Google hisobi (yoki Firebase Email/Parol hisobi) autentifikatsiyadan o‘tishi mumkin, lekin ruxsatlar qat’iy ravishda UID asosida `/admins/{uid}` va `/users/{uid}` hamda Auth Custom Claims orqali tekshiriladi:

- `super_admin` — barcha modullar, administratorlarni taklif qilish/o‘chirish/rolini o‘zgartirish/bloklash, tizim sozlamalari (`/settings/system`), migratsiya markazi.
- `admin` — talabalar, rahbarlar, guruhlar, mavzular, arizalar, monitoring, davomat, hujjatlar, hisobotlar va audit loglari.
- `supervisor` — biriktirilgan talabalar bosqichlari, tekshiruv/xulosalar, davomat.
- `student` — alohida Talaba Portali orqali mavzu tanlash, ariza yuborish va hujjat yuklash.

### Birinchi Super Adminni xavfsiz faollashtirish
Frontend kodidan istalgan foydalanuvchi tizimni egallab ololmasligi uchun birinchi `super_admin` faqat server tomonidagi maxfiy kalit orqali yaratiladi:
1. `functions/.env.example` dan `functions/.env` yarating va kuchli `ADMIN_BOOTSTRAP_KEY` hamda `FIRESTORE_DATABASE_ID` ni kiriting.
2. Cloud Functions’ni joylang:
   ```bash
   cd functions && npm install && cd ..
   firebase deploy --only functions
   ```
3. Admin Panelga istalgan Google hisob bilan kiring; agar `/settings/system.initialized == false` bo‘lsa, “Birinchi Super Adminni faollashtirish” formasi ko‘rinadi — o‘sha yerga `ADMIN_BOOTSTRAP_KEY` ni kiriting. Kalit `crypto.timingSafeEqual` orqali tekshiriladi va tizim `initialized: true` bo‘lgach avtomatik yopiladi.

---

## 3. Firebase Console va Xavfsizlik Qoidalari

1. **Firebase Authentication**: **Google** (majburiy) va kerak bo‘lsa **Email/Password** provayderlarini yoqing.
2. **Firestore Rules va Indexes**:
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes
   ```
3. **Firebase Storage Rules**:
   ```bash
   firebase deploy --only storage
   ```
4. **Eski hujjatlar migratsiyasi**: Admin Panel → *Sozlamalar* → *Migratsiya markazi* (yoki *Hujjatlar* bo‘limi) orqali eski `documentContents` Base64 fayllarni Firebase Storage ga xavfsiz ko‘chirish va `teachers` kolleksiyasini sinxronlash mumkin.

---

## 4. Testlar va Tekshiruv Holati

- `npm run lint`: ESLint (`firestore.rules`, `src/**`, `student-portal/src/**`) — sintaksis, import va Firestore security rules qoidalarini tekshiradi.
- `npm test`: `tests/businessLogic.test.mjs` — biznes-mantiq, CSV himoyasi, sahifalash, hardcode email yo‘qligi va RBAC qoidalarini tekshiradi.
- `npm run build` & `npm --prefix student-portal run build`: Ikkala portalning production build tekshiruvi.
- *Eslatma*: Konteynerda Java (JDK) mavjud emasligi sababli Firebase Emulator Suite mahalliy ishga tushirilmagan; jonli Storage/Cloud Functions oqimlari `firebase deploy` dan so‘ng real Firebase muhitida yakuniy sinovdan o‘tkazilishi kerak.

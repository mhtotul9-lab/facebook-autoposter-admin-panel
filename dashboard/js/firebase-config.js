// ধাপ: Firebase Console > Project settings (গিয়ার আইকন) > General > Your apps > Web app (</>) এ গিয়ে
// যে firebaseConfig পাবেন, সেটা নিচে বসান। (এই মানগুলো গোপন নয় — আসল নিরাপত্তা Firestore rules দেয়।)
// সম্পূর্ণ গাইড: ড্যাশবোর্ডের "সেটআপ গাইড" পেজ, ধাপ ১.৬।
export const firebaseConfig = {
  apiKey: "PUT_YOUR_API_KEY",
  authDomain: "PUT_YOUR_PROJECT.firebaseapp.com",
  projectId: "PUT_YOUR_PROJECT_ID",
  storageBucket: "PUT_YOUR_PROJECT.appspot.com",
  messagingSenderId: "PUT_YOUR_SENDER_ID",
  appId: "PUT_YOUR_APP_ID"
};

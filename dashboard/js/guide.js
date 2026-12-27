// Step-by-step setup guide (Bengali). Ticks are remembered in this browser only.
import { $, $$, esc, bn, S, icon, copyText } from './core.js';

const KEY = 'autoposter-guide-done';
const loadDone = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (_) { return {}; } };
const saveDone = (d) => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (_) { /* private mode */ } };

const k = (t) => `<span class="kbd">${t}</span>`;
let codes = [];
const code = (text) => { codes.push(text); return `<div class="codebox"><button class="btn sm copy" data-copy="${codes.length - 1}">কপি</button>${esc(text)}</div>`; };

function parts() {
  codes = [];
  const uid = S.user ? S.user.uid : 'আপনার-UID';
  const rules = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == "${uid}";
    }
  }
}`;
  return [
    { id: 'p1', title: 'Firebase সেটআপ (ডেটা রাখার জায়গা) — ফ্রি', time: '১৫ মিনিট', steps: [
      ['প্রজেক্ট বানান', `<p><b>console.firebase.google.com</b> এ যান (Google অ্যাকাউন্টে লগইন করে)।</p><ol><li>${k('Create a project')} / ${k('Add project')} চাপুন।</li><li>নাম দিন (যেমন <b>social-autoposter</b>) → ${k('Continue')}।</li><li>Google Analytics লাগবে না — বন্ধ করে ${k('Create project')} চাপুন।</li></ol>`],
      ['Firestore Database চালু করুন', `<ol><li>বাম মেনুতে ${k('Build')} → ${k('Firestore Database')} → ${k('Create database')}।</li><li>Location: <b>asia-south1 (Mumbai)</b> বাছাই করুন (বাংলাদেশের কাছে) → ${k('Next')}।</li><li>${k('Start in production mode')} বাছাই করে ${k('Create')} চাপুন।</li></ol>`],
      ['Authentication (লগইন) চালু করুন', `<ol><li>বাম মেনুতে ${k('Build')} → ${k('Authentication')} → ${k('Get started')}।</li><li>${k('Sign-in method')} ট্যাবে ${k('Email/Password')} বাছাই করুন → প্রথম সুইচটা ${k('Enable')} করে ${k('Save')}।</li></ol>`],
      ['আপনার Admin অ্যাকাউন্ট বানান', `<ol><li>${k('Users')} ট্যাব → ${k('Add user')}।</li><li>আপনার ইমেইল ও একটা <b>শক্ত পাসওয়ার্ড</b> দিন → ${k('Add user')}। এটাই ড্যাশবোর্ডে লগইনের ইমেইল-পাসওয়ার্ড।</li><li>(অতিরিক্ত নিরাপত্তা) ${k('Settings')} ট্যাব → ${k('User actions')} → ${k('Enable create (sign-up)')} বন্ধ করে দিন, যাতে নতুন কেউ অ্যাকাউন্ট খুলতে না পারে। অপশনটা না পেলে বাদ দিন।</li></ol>`],
      ['নিরাপত্তার নিয়ম (Rules) বসান — সবচেয়ে জরুরি', `<p>এই ধাপে ঠিক হয় শুধু <b>আপনি</b>ই ডেটা পড়তে পারবেন। ড্যাশবোর্ডে একবার লগইন করলে নিচের কোডে আপনার UID নিজে থেকে বসে যাবে।</p><ol><li>Firestore Database → ${k('Rules')} ট্যাব।</li><li>সব লেখা মুছে নিচের কোড পেস্ট করুন → ${k('Publish')}।</li></ol>${code(rules)}<p class="small">UID এখানেও দেখতে পাবেন: ${k('Authentication → Users')} → আপনার সারির "User UID", অথবা এই ড্যাশবোর্ডের "সেটিংস" পেজ।</p>`],
      ['Web app-এর config নিন', `<ol><li>বাম ওপরে গিয়ার আইকন ⚙ → ${k('Project settings')}।</li><li>${k('General')} ট্যাবে নিচে ${k('Your apps')} → <b>&lt;/&gt; (Web)</b> আইকন চাপুন।</li><li>একটা নাম দিন → ${k('Register app')}। (Hosting টিক দেবেন না)</li><li>যে <code>firebaseConfig = { … }</code> দেখাবে, সেটা কপি করুন।</li><li>GitHub-এ আপনার repo-র <code>dashboard/js/firebase-config.js</code> ফাইলটা খুলুন (${k('✏️ Edit')}) → <code>PUT_…</code> লেখা মানগুলো আপনার মান দিয়ে বদলান → ${k('Commit changes')}।</li></ol>`],
      ['Service Account key নিন (পোস্টারের জন্য)', `<ol><li>${k('Project settings')} → ${k('Service accounts')} ট্যাব।</li><li>${k('Generate new private key')} → ${k('Generate key')}। একটা <b>.json</b> ফাইল ডাউনলোড হবে।</li><li>ফাইলটা নোটপ্যাডে খুলে <b>পুরো লেখা</b> কপি করে রাখুন — পরের পর্বে (ধাপ ২.৪) GitHub Secret-এ বসাবেন।</li></ol><p class="small">⚠ এই ফাইল কাউকে দেবেন না, repo-তেও রাখবেন না।</p>`],
    ] },
    { id: 'p2', title: 'GitHub সেটআপ (পোস্টার চালানোর জায়গা) — ফ্রি', time: '১৫ মিনিট', steps: [
      ['Private repo বানান', `<ol><li><b>github.com</b> → ${k('New repository')}।</li><li>নাম: <b>social-autoposter</b> · <b>Private</b> বাছাই করুন → ${k('Create repository')}।</li></ol><p class="small">Private রাখলে মাসে ২০০০ মিনিট ফ্রি, যা আমাদের সময়সূচির জন্য যথেষ্ট।</p>`],
      ['প্রজেক্টের ফাইল আপলোড করুন', `<ol><li>ZIP আনজিপ করুন। ভেতরের <b>সব ফাইল-ফোল্ডার</b> (<code>dashboard</code>, <code>accounts</code>, <code>fonts</code>, <code>runner.py</code>, <code>app.py</code> … সব) একসাথে সিলেক্ট করুন।</li><li>repo পেজে ${k('uploading an existing file')} (বা ${k('Add file → Upload files')}) চাপুন → ফাইলগুলো টেনে ছাড়ুন → ${k('Commit changes')}।</li><li><b>গুরুত্বপূর্ণ:</b> <code>.github</code> ফোল্ডারটা (লুকানো ফোল্ডার) অনেক সময় ওঠে না। আপলোডের পর repo-তে ${k('.github/workflows/autoposter.yml')} আছে কিনা দেখুন। না থাকলে: ${k('Add file → Create new file')} → নামের ঘরে <code>.github/workflows/autoposter.yml</code> লিখুন (স্ল্যাশ দিলেই ফোল্ডার হয়) → ZIP-এর ভেতরের ওই ফাইলের লেখা পেস্ট করে ${k('Commit')}।</li></ol>`],
      ['Actions চালু করুন', `<p>repo-র ${k('Actions')} ট্যাবে যান। কিছু চালু করতে বললে সবুজ বোতাম চাপুন। বামে "Autoposter" দেখা গেলে ঠিক আছে।</p>`],
      ['Secret বসান', `<ol><li>repo → ${k('Settings')} → ${k('Secrets and variables')} → ${k('Actions')} → ${k('New repository secret')}।</li><li>Name: <b>FIREBASE_SERVICE_ACCOUNT</b> · Secret: ধাপ ১.৬-এর <b>.json ফাইলের পুরো লেখা</b> → ${k('Add secret')}।</li><li>(ঐচ্ছিক) আরেকটা: Name <b>GEMINI_API_KEY</b> · Secret: আপনার Gemini key। না দিলেও চলবে — "সেটিংস" পেজেও বসাতে পারবেন।</li></ol>`],
      ['ড্যাশবোর্ডের জন্য GitHub Token বানান', `<p>এটা দিয়ে ড্যাশবোর্ড থেকে ছবি আপলোড ও "এখনই চালান" কাজ করবে।</p><ol><li>GitHub-এ ডান ওপরে প্রোফাইল ছবি → ${k('Settings')} → একদম নিচে ${k('Developer settings')} → ${k('Personal access tokens')} → ${k('Fine-grained tokens')} → ${k('Generate new token')}।</li><li>Name: <b>autoposter-dashboard</b> · Expiration: <b>সর্বোচ্চ (১ বছর)</b>।</li><li>${k('Repository access')} → ${k('Only select repositories')} → আপনার <b>social-autoposter</b> repo।</li><li>${k('Permissions')} → ${k('Repository permissions')}: <b>Contents → Read and write</b> আর <b>Actions → Read and write</b>। (Metadata নিজে থেকে Read থাকবে)</li><li>${k('Generate token')} → দেখানো <code>github_pat_…</code> কপি করুন (পরে আর দেখা যাবে না)।</li><li>ড্যাশবোর্ডের <a href="#/settings">সেটিংস</a> পেজে ইউজারনেম, repo-র নাম আর এই Token বসিয়ে ${k('সংযোগ যাচাই')} চাপুন।</li></ol>`],
    ] },
    { id: 'p3', title: 'Vercel-এ ড্যাশবোর্ড চালু করুন — ফ্রি', time: '৫ মিনিট', steps: [
      ['প্রজেক্ট ইমপোর্ট', `<ol><li><b>vercel.com</b> → ${k('Add New…')} → ${k('Project')}।</li><li>GitHub থেকে <b>social-autoposter</b> repo-র পাশে ${k('Import')}।</li><li><b>Root Directory</b>-এর পাশে ${k('Edit')} চেপে <b>dashboard</b> বাছাই করুন। (এটা না করলে সাইট খালি আসবে!)</li><li>Framework Preset: <b>Other</b> · বাকি যেমন আছে থাকুক → ${k('Deploy')}।</li></ol>`],
      ['লিংক খুলে লগইন করুন', `<p>Deploy শেষ হলে Vercel একটা লিংক দেবে (যেমন <code>social-autoposter.vercel.app</code>)। এটাই আপনার Admin Panel। ধাপ ১.৪-এ বানানো ইমেইল-পাসওয়ার্ড দিয়ে ঢুকুন। লিংকটা কাউকে দেবেন না — সার্চ ইঞ্জিনেও আসবে না।</p><p class="small">পরে firebase-config.js বা অন্য ফাইল বদলালে Vercel নিজে থেকে নতুন করে Deploy করে।</p>`],
    ] },
    { id: 'p4', title: 'Facebook Page সংযোগ (Meta Business Settings)', time: '২০ মিনিট', steps: [
      ['কী বানাচ্ছেন বুঝে নিন', `<p>আমরা একটা <b>System User Token</b> বানাব — এটা আপনার Page-এ পোস্ট করার "চাবি", আর এর <b>মেয়াদ শেষ হয় না</b>। এর জন্য একটা Meta Developer App আর Business Portfolio লাগে। সবই ফ্রি। <span class="small">(Meta মাঝে মাঝে মেনুর নাম বদলায়; নাম একটু আলাদা দেখালে কাছাকাছি নামেরটা বাছুন।)</span></p>`],
      ['Developer App বানান', `<ol><li><b>developers.facebook.com</b> → ${k('My Apps')} → ${k('Create App')}।</li><li>নাম দিন (যেমন <b>Autoposter</b>)। Use case-এ ${k('Other')} → App type ${k('Business')} বাছাই করুন।</li><li>অ্যাপটা বানানো হলে Development mode-এই থাকতে দিন — আপনার নিজের Page-এর জন্য এটাই চলে।</li></ol>`],
      ['Business Portfolio ও Page লিংক', `<ol><li><b>business.facebook.com</b> → ${k('Business settings')}। Business account না থাকলে বানান।</li><li>${k('Accounts')} → ${k('Pages')} → ${k('Add')} → আপনার Page যোগ করুন (যে Page-এর আপনি Admin)।</li><li>অ্যাপটা এই Business-এর সাথে যুক্ত করুন: ${k('Accounts')} → ${k('Apps')} → ${k('Add')} → আপনার app।</li></ol>`],
      ['System User বানান', `<ol><li>${k('Users')} → ${k('System users')} → ${k('Add')}।</li><li>নাম: <b>autoposter</b> · Role: <b>Admin</b> → ${k('Create system user')}।</li></ol>`],
      ['System User-কে Page ও App দিন, তারপর Token বানান', `<ol><li>System user বাছাই করে ${k('Add assets')} চাপুন।</li><li>${k('Pages')} → আপনার Page → <b>Full control (Manage Page)</b> অন করুন → ${k('Save changes')}।</li><li>আবার ${k('Add assets')} → ${k('Apps')} → আপনার app → <b>Full control</b> → Save।</li><li>(Instagram চাইলে) ${k('Instagram accounts')} → আপনার অ্যাকাউন্ট → Full control।</li><li>এবার ${k('Generate token')} → App: আপনার app বাছাই → Token expiration: <b>Never</b>।</li><li>Permissions থেকে এগুলো টিক দিন:<ul><li><b>pages_show_list</b></li><li><b>pages_read_engagement</b></li><li><b>pages_manage_posts</b></li><li>Instagram-এর জন্য: <b>instagram_basic</b> ও <b>instagram_content_publish</b></li><li>(থাকলে) <b>business_management</b></li></ul></li><li>${k('Generate token')} চেপে দেখানো লম্বা <code>EAA…</code> Token কপি করুন। এটা আর দেখা যাবে না — নিরাপদে রাখুন।</li></ol>`],
      ['Page ID খুঁজুন', `<p>Facebook-এ আপনার Page খুলুন → ${k('About')} (পরিচিতি) → নিচে ${k('Page transparency')} → <b>Page ID</b> (সংখ্যা)। অথবা Business Settings → Pages-এ Page-এর নামের নিচেই ID লেখা থাকে।</p>`],
      ['ড্যাশবোর্ডে Page যোগ করুন', `<ol><li><a href="#/pages">Facebook Page</a> পেজে ${k('নতুন Page যোগ করুন')}।</li><li>নাম ও ব্র্যান্ড নাম দিন → পরের ধাপে Page ID আর Token বসান।</li><li>${k('সংযোগ যাচাই করুন')} চাপুন। সবুজ "সংযোগ ঠিক আছে ✓" এলে সব ঠিক। লাল এলে কারণটা বাংলায় লেখা থাকবে।</li></ol>`],
    ] },
    { id: 'p5', title: 'Instagram সংযোগ', time: '৫ মিনিট', steps: [
      ['Instagram-কে Professional করুন', `<p>Instagram অ্যাপ → Profile → ☰ → ${k('Settings')} → ${k('Account type and tools')} → ${k('Switch to professional account')} → <b>Business</b> (বা Creator) বাছাই করুন।</p>`],
      ['Facebook Page-এর সাথে লিংক করুন', `<p>Facebook Page → ${k('Settings')} → ${k('Linked accounts')} (বা ${k('Instagram')}) → ${k('Connect account')} → Instagram-এ লগইন করে অনুমতি দিন।</p><p class="small">অথবা Instagram অ্যাপে: ${k('Edit profile')} → ${k('Page')} → আপনার Page বাছাই।</p>`],
      ['Token-এ Instagram অনুমতি আছে কিনা দেখুন', `<p>ধাপ ৪.৫-এ Instagram অ্যাকাউন্টও System User-কে দিয়েছিলেন, আর Token-এ <b>instagram_basic</b>, <b>instagram_content_publish</b> টিক ছিল — নিশ্চিত করুন। না থাকলে নতুন Token বানিয়ে Page-এর সেটিংসে বসান।</p>`],
      ['ড্যাশবোর্ডে যাচাই করুন', `<p><a href="#/instagram">Instagram</a> পেজে ${k('সংযুক্ত করুন')} → "Instagram খুঁজুন ও যাচাই করুন" চাপুন। অ্যাকাউন্ট পেলে ইউজারনেম নিজে বসে যাবে → সুইচ অন করে সংরক্ষণ করুন। এরপর প্ল্যানে প্রতি পোস্টের পাশে <b>IG</b> টিক দিলেই Instagram-এও যাবে।</p><p class="small">Instagram ছবির আকার ৪:৫ থেকে ১.৯১:১-এর মধ্যে লাগে — বেশি লম্বা/চওড়া ছবিতে সিস্টেম নিজে ঝাপসা ব্যাকগ্রাউন্ড দিয়ে ঠিক করে নেয়।</p>`],
    ] },
    { id: 'p6', title: 'প্রথম টেস্ট', time: '৫ মিনিট', steps: [
      ['প্ল্যান বানান', `<p><a href="#/plan">পোস্ট প্ল্যান</a> পেজে "অটো প্ল্যান জেনারেটর" দিয়ে সময়সূচি সাজান → ${k('সংরক্ষণ করুন')}।</p>`],
      ['কিছু ছবি আপলোড করুন', `<p><a href="#/media">মিডিয়া লাইব্রেরি</a>-তে কয়েকটা ছবি দিন। (আগের Jolrasi-র জন্য ফোল্ডারের নাম <b>jolrasi</b> আইডি দিয়ে Page বানালে ZIP-এর <code>accounts/jolrasi/images</code> এর ছবিগুলো নিজে থেকেই কাজে লাগবে।)</p>`],
      ['টেস্ট রান', `<p>প্ল্যান পেজে যেকোনো সারির ▶ বোতাম → <b>"টেস্ট"</b>। ১-২ মিনিট পর <a href="#/logs">পোস্ট লগ</a>-এ "টেস্ট" অবস্থায় দেখা যাবে কী পোস্ট হতো। সব ঠিক থাকলে এবার একটা ▶ → <b>"সত্যিই এখনই পোস্ট করুন"</b> দিয়ে আসল পোস্ট দেখুন।</p>`],
      ['স্বয়ংক্রিয় চলা', `<p>এরপর আর কিছু করতে হবে না। GitHub প্রতি ৩০ মিনিটে (সকাল ৬টা–রাত ১২:৩০) পোস্টার চালাবে, আর সময় হলে পোস্ট যাবে। "ওভারভিউ" পেজের ওপরে "পোস্টার সক্রিয়" লেখা দেখে বুঝবেন সব ঠিক আছে।</p>`],
    ] },
    { id: 'p8', title: 'নতুন সুবিধা: ক্যাটেগরি, ভাষা, Google Drive, AI ছবি', time: '১৫ মিনিট', steps: [
      ['Google Drive API চালু করুন (একবারই)', `<ol><li><b>console.cloud.google.com</b> খুলুন, ওপরের প্রজেক্ট-বাছাইয়ে আপনার Firebase প্রজেক্ট (<b>post-for-admin-panel</b>) বাছাই করুন।</li><li>বাম মেনু ${k('APIs & Services')} → ${k('Library')}।</li><li>সার্চে <b>Google Drive API</b> লিখে ফলাফলে চাপুন → ${k('Enable')}।</li></ol>`],
      ['Drive-এ ফোল্ডার বানিয়ে শেয়ার করুন', `<ol><li>drive.google.com → ${k('New')} → ${k('New folder')} (যেমন: Cosmetics-Page)। ভেতরে ছবি/ভিডিও রাখুন।</li><li>ফোল্ডারে রাইট-ক্লিক → ${k('Share')}।</li><li>Add people-এ সার্ভিস অ্যাকাউন্টের ইমেইল বসান (<a href="#/plan">পোস্ট প্ল্যান</a> → Google Drive ট্যাবে দেখা যায়; বা JSON ফাইলের <code>client_email</code>)।</li><li>Role: <b>Viewer</b> → ${k('Send')}। (ইমেইল না যাওয়ার সতর্কতা এলে ${k('Share anyway')})</li><li>ফোল্ডার খুলে ব্রাউজারের লিংক কপি করুন।</li></ol>`],
      ['Page-এ ক্যাটেগরি ও ভাষা বাছুন', `<p><a href="#/pages">Facebook Page</a> → Page-এর ${k('সম্পাদনা')} → ধাপ ১: <b>পেজের ক্যাটেগরি</b> ও <b>পোস্টের ভাষা</b> বাছাই করুন → ${k('সংরক্ষণ করুন')}।</p>`],
      ['প্ল্যানে Drive লিংক ও ধরন বসান', `<ol><li><a href="#/plan">পোস্ট প্ল্যান</a> → Page বাছুন → ${k('Google Drive')} ট্যাব → ফোল্ডারের লিংক বসান।</li><li>${k('ক্যাপশন ও ট্যাগ')} ট্যাবে হ্যাশট্যাগের ধরন বাছুন।</li><li>${k('সময়সূচি')} ট্যাবে ধরন বাছুন: <b>ছবি/ভিডিও</b> (Drive থেকে), <b>AI ডিজাইন ছবি</b>, <b>লেখার কার্ড</b> (AI-র লেখা)।</li><li>${k('সংরক্ষণ করুন')} চাপুন, তারপর ▶ → <b>টেস্ট</b> দিয়ে দেখে নিন।</li></ol>`],
    ] },
    { id: 'p9', title: 'পোস্টার ঠিক সময়ে চালানোর স্থায়ী ব্যবস্থা (cron-job.org) — ফ্রি', time: '১০ মিনিট', steps: [
      ['কেন দরকার', `<p>GitHub-এর নিজের টাইমার (schedule) ফ্রি অ্যাকাউন্টে প্রায়ই দেরি করে বা রান বাদ দেয় — কখনো ৬-৭ ঘণ্টায় একবার চলে। তখন নির্দিষ্ট সময়ের পোস্ট মিস হয়। সমাধান: cron-job.org (ফ্রি) প্রতি ১০ মিনিটে GitHub-কে ডেকে পোস্টার চালু করবে।</p>`],
      ['GitHub-এ আলাদা Token বানান', `<ol><li>github.com → ডান ওপরে প্রোফাইল ছবি → ${k('Settings')} → একদম নিচে ${k('Developer settings')} → ${k('Personal access tokens')} → ${k('Fine-grained tokens')} → ${k('Generate new token')}।</li><li>Token name: <b>cron-trigger</b> · Expiration: <b>1 year</b>।</li><li>Repository access: ${k('Only select repositories')} → আপনার autoposter repo বাছুন।</li><li>${k('Permissions')} → ${k('Repository permissions')} → <b>Actions</b> → <b>Read and write</b>।</li><li>${k('Generate token')} চেপে Token কপি করুন (পরে আর দেখাবে না)।</li></ol>`],
      ['cron-job.org-তে অ্যাকাউন্ট ও Job বানান', `<ol><li><b>cron-job.org</b> → ${k('Sign up')} (ইমেইল ভেরিফাই করুন) → লগইন → ${k('Create cronjob')}।</li><li>Title: <b>autoposter</b></li><li>URL (আপনার ইউজারনেম ও repo নাম বসিয়ে):</li></ol>${code('https://api.github.com/repos/আপনার-ইউজারনেম/আপনার-repo-নাম/actions/workflows/autoposter.yml/dispatches')}<ol start="4"><li>Execution schedule: ${k('Every 10 minutes')} বাছুন। (সময় শুধু সকাল ৬টা–রাত ১২:৩০ চাইলে ${k('User-defined')} → Hours: <b>0–18</b> (UTC) বাছুন; cron-job.org-র Settings-এ Timezone UTC থাকলে।)</li></ol>`],
      ['Advanced সেটিং (Header ও Body)', `<ol><li>Job-এর ${k('ADVANCED')} ট্যাব খুলুন।</li><li>${k('Request method')} = <b>POST</b></li><li>${k('Headers')}-এ ৪টা যোগ করুন (Key → Value):<br><b>Authorization</b> → <code>Bearer আপনার-Token</code><br><b>Accept</b> → <code>application/vnd.github+json</code><br><b>X-GitHub-Api-Version</b> → <code>2022-11-28</code><br><b>Content-Type</b> → <code>application/json</code></li><li>${k('Request body')}-তে:</li></ol>${code('{"ref":"main"}')}<ol start="5"><li>${k('Create')} বা ${k('Save')} চাপুন।</li></ol>`],
      ['পরীক্ষা করুন', `<p>Job-এর পাশে ${k('Test run')} চাপুন → ফলাফলে <b>HTTP 204</b> (Success) আসা চাই। তারপর GitHub repo → ${k('Actions')} → "Autoposter"-এ নতুন একটা রান দেখা যাবে। ২-৩ মিনিট পর ড্যাশবোর্ডের ওপরে "পোস্টার সক্রিয়" দেখাবে।</p><p class="small">৪০১ আসলে Token ভুল; ৪০৪ আসলে URL-এর নাম ভুল বা Token-এ repo/Actions অনুমতি নেই; ৪২২ আসলে Body-তে <code>{"ref":"main"}</code>-এর branch নাম মেলেনি।</p>`],
    ] },
    { id: 'p7', title: 'সমস্যা হলে', time: '', steps: [
      ['"Token ভুল / মেয়াদোত্তীর্ণ"', '<p>System User থেকে নতুন Token বানিয়ে Page-এর সম্পাদনায় বসান। Token বানানোর সময় অবশ্যই <b>Never</b> expiration বাছুন।</p>'],
      ['যাচাই হলো কিন্তু পোস্ট হচ্ছে না', '<p><a href="#/logs">পোস্ট লগ</a> দেখুন — কারণ লেখা থাকে। সবচেয়ে সাধারণ কারণ: Token-এ <b>pages_manage_posts</b> নেই, System User-কে Page "Full control" দেওয়া হয়নি, বা GitHub-এ <b>FIREBASE_SERVICE_ACCOUNT</b> secret ভুল।</p>'],
      ['"পোস্টার এখনো চলেনি"', '<p>GitHub repo → Actions → Autoposter → ${k("Run workflow")} চেপে একবার হাতে চালান। লাল ✗ এলে ভেতরে ঢুকে লগ পড়ুন। Secret ঠিক আছে কিনা দেখুন।</p>'.replace('${k("Run workflow")}', k('Run workflow'))],
      ['Instagram পোস্ট ব্যর্থ', '<p>অ্যাকাউন্ট Business/Creator কিনা, Page-এর সাথে লিংক করা কিনা, আর Token-এ instagram_content_publish আছে কিনা মিলিয়ে নিন। ড্যাশবোর্ডের Instagram পেজে "যাচাই" চাপুন।</p>'],
      ['ছবি আপলোড হচ্ছে না', '<p>সেটিংসে GitHub Token-এর <b>Contents: Read and write</b> অনুমতি আছে কিনা দেখুন। ভিডিও ৫০MB-র বেশি হলে ছোট করে দিন।</p>'],
    ] },
  ];
}

export function renderGuide(view) {
  const done = loadDone();
  const data = parts();
  const total = data.reduce((n, p) => n + p.steps.length, 0);
  const count = () => Object.values(loadDone()).filter(Boolean).length;
  view.innerHTML = `
    <div class="page-head"><div class="grow"><h2>সেটআপ গাইড</h2><p>শূন্য থেকে চালু করা পর্যন্ত — প্রতিটি ধাপ বাংলায়। শেষ করা ধাপে টিক দিন, পরে আবার এসে দেখা যাবে কোথায় ছিলেন।</p></div>
      <div class="guide-progress card card-pad" style="padding:10px 16px"><span class="small muted">অগ্রগতি</span><div class="progress" style="width:140px"><i id="gpBar" style="width:${(count() / total) * 100}%"></i></div><b id="gpNum">${bn(count())}/${bn(total)}</b></div></div>
    <div class="stack">${data.map((p, pi) => `<details class="part" ${pi === 0 ? 'open' : ''}><summary><span class="num">${bn(pi + 1)}</span><span class="grow">${esc(p.title)}</span>${p.time ? `<span class="badge b-mute">~${esc(p.time)}</span>` : ''}<span class="chev">${icon('chev', 20)}</span></summary>
      <div class="body">${p.steps.map(([t, html], si) => { const id = `${p.id}.${si + 1}`; return `<div class="step"><label style="padding-top:2px"><input type="checkbox" data-step="${id}" ${done[id] ? 'checked' : ''}></label><div><h4>${bn(pi + 1)}.${bn(si + 1)} — ${esc(t)}</h4><div class="txt">${html}</div></div></div>`; }).join('')}</div></details>`).join('')}</div>`;
  $$('[data-step]', view).forEach((c) => { c.onchange = () => { const d = loadDone(); d[c.dataset.step] = c.checked; saveDone(d); $('#gpBar', view).style.width = `${(count() / total) * 100}%`; $('#gpNum', view).textContent = `${bn(count())}/${bn(total)}`; }; });
  view.onclick = (e) => { const b = e.target.closest('[data-copy]'); if (b) copyText(codes[+b.dataset.copy]); };
}

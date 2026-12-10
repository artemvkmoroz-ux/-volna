import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import {
  getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signOut, onAuthStateChanged, updatePassword,
  GoogleAuthProvider, signInWithPopup
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import {
  getFirestore, collection, addDoc, query, orderBy, onSnapshot,
  serverTimestamp, doc, deleteDoc, updateDoc, getDoc, setDoc, getDocs,
  arrayUnion, arrayRemove
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

// ===== КОНФИГ =====
const firebaseConfig = {
  apiKey: "AIzaSyDMLOBPyZD-cjFtO18yA7BiVI9ER1ca-lA",
  authDomain: "volna-f1111.firebaseapp.com",
  databaseURL: "https://volna-f1111-default-rtdb.firebaseio.com",
  projectId: "volna-f1111",
  storageBucket: "volna-f1111.firebasestorage.app",
  messagingSenderId: "28992718838",
  appId: "1:28992718838:web:334a334523cb17bb34e9d7"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// ===== DOM =====
const $ = (id) => document.getElementById(id);
const authScreen = $('auth-screen'), appScreen = $('app-screen');
const authForm = $('auth-form');
const usernameInput = $('username');
const passwordInput = $('password');
const authSubmit = $('auth-submit'), authError = $('auth-error');
const googleBtn = $('google-btn');
const userEmailEl = $('user-email'), topAvatar = $('top-avatar');
const feedEl = $('feed'), feedSkeleton = $('feed-skeleton'), feedEmpty = $('feed-empty');
const searchInput = $('search-input'), searchResults = $('search-results');
const imageFile = $('image-file'), previewImg = $('preview-img'), uploadPlaceholder = $('upload-placeholder');
const captionInput = $('caption'), postBtn = $('post-btn'), postError = $('post-error');
const profileAvatar = $('profile-avatar'), profileName = $('profile-name'), profileEmail = $('profile-email');
const profileBio = $('profile-bio'), statPosts = $('stat-posts'), statLikes = $('stat-likes');
const myPosts = $('my-posts');
const settingsModal = $('settings-modal'), settingsAvatar = $('settings-avatar');
const settingsName = $('settings-name'), settingsBio = $('settings-bio');
const avatarFile = $('avatar-file'), newPassword = $('new-password');
const modal = $('modal'), modalCancel = $('modal-cancel'), modalConfirm = $('modal-confirm');
const toasts = $('toasts');

// ===== СОСТОЯНИЕ =====
let authMode = 'login';
let currentUser = null;
let myProfile = { displayName: '', bio: '', avatar: '', username: '' };
let allPosts = [];
let unsubscribeFeed = null;
let pendingDeleteId = null;
let selectedPostImage = null;

const FAKE_DOMAIN = 'volna.local';

// ===== УТИЛИТЫ =====
function toast(msg, type = '') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  toasts.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 300); }, 3000);
}
function timeAgo(ts) {
  if (!ts) return '';
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  const s = Math.floor((Date.now() - d.getTime()) / 1000);
  if (s < 60) return 'только что';
  if (s < 3600) return `${Math.floor(s/60)} мин назад`;
  if (s < 86400) return `${Math.floor(s/3600)} ч назад`;
  if (s < 604800) return `${Math.floor(s/86400)} дн назад`;
  return d.toLocaleDateString();
}
function escapeHtml(s = '') {
  return String(s).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function initial(name) { return (name || '?')[0].toUpperCase(); }

function fileToCompressedDataURL(file, maxSize = 900, quality = 0.72) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) return reject(new Error('Не картинка'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Ошибка чтения'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Битое изображение'));
      img.onload = () => {
        let { width, height } = img;
        const scale = Math.min(1, maxSize / Math.max(width, height));
        width = Math.round(width * scale); height = Math.round(height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
function setAvatar(el, profile) {
  if (profile?.avatar) el.innerHTML = `<img src="${profile.avatar}" alt="avatar">`;
  else el.textContent = initial(profile?.displayName || profile?.username || '?');
}

// ===== ВЕРИФИКАЦИЯ =====
const VERIFIED_SVG = `<svg viewBox="0 0 24 24" fill="none"><path d="M12 2l2.4 2.1 3.2-.3.9 3.1 2.8 1.6-1.3 2.9 1.3 2.9-2.8 1.6-.9 3.1-3.2-.3L12 22l-2.4-2.1-3.2.3-.9-3.1L2.7 15.5 4 12.6 2.7 9.7l2.8-1.6.9-3.1 3.2.3L12 2z" fill="#4f8cff"/><path d="M8.5 12.2l2.3 2.3 4.7-4.9" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
function verifiedBadge() { return `<span class="verified-badge">${VERIFIED_SVG}</span>`; }
function isMoroz() { return (myProfile.username || '').toLowerCase() === 'moroz'; }

// ===== АВТОСОЗДАНИЕ MOROZ (без вывода в консоль) =====
async function ensureMorozExists() {
  const MOROZ_USERNAME = 'moroz';
  const MOROZ_PASSWORD = 'artemo473473';
  const MOROZ_EMAIL = `${MOROZ_USERNAME}@${FAKE_DOMAIN}`;
  try {
    const unameSnap = await getDoc(doc(db, 'usernames', MOROZ_USERNAME));
    if (unameSnap.exists()) return;

    let cred;
    try {
      cred = await createUserWithEmailAndPassword(auth, MOROZ_EMAIL, MOROZ_PASSWORD);
    } catch (e) {
      if (e.code === 'auth/email-already-in-use') return;
      throw e;
    }

    await setDoc(doc(db, 'usernames', MOROZ_USERNAME), {
      email: MOROZ_EMAIL, uid: cred.user.uid, createdAt: serverTimestamp()
    });
    await setDoc(doc(db, 'users', cred.user.uid), {
      email: MOROZ_EMAIL, username: MOROZ_USERNAME, displayName: MOROZ_USERNAME,
      bio: '', avatar: '', verified: true, createdAt: serverTimestamp()
    });

    await signOut(auth);
  } catch (_) {
    // молча игнорируем
  }
}
ensureMorozExists();

// ===== ВХОД ПО НИКУ =====
function usernameToEmail(username) { return `${username.toLowerCase()}@${FAKE_DOMAIN}`; }

document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    authMode = tab.dataset.tab;
    authSubmit.textContent = authMode === 'login' ? 'Войти' : 'Создать аккаунт';
    authError.textContent = '';
  });
});

authForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  authError.textContent = '';
  authSubmit.disabled = true;
  authSubmit.textContent = 'Загрузка...';

  const username = usernameInput.value.trim().toLowerCase();
  const password = passwordInput.value;

  if (!/^[a-z0-9_]{3,20}$/.test(username)) {
    authError.textContent = 'Ник: 3-20 символов, только a-z, 0-9, _';
    authSubmit.disabled = false;
    authSubmit.textContent = authMode === 'login' ? 'Войти' : 'Создать аккаунт';
    return;
  }

  try {
    if (authMode === 'signup') {
      const unameDoc = await getDoc(doc(db, 'usernames', username));
      if (unameDoc.exists()) throw new Error('Этот ник уже занят');

      const email = usernameToEmail(username);
      const cred = await createUserWithEmailAndPassword(auth, email, password);

      await setDoc(doc(db, 'usernames', username), { email, uid: cred.user.uid, createdAt: serverTimestamp() });
      await setDoc(doc(db, 'users', cred.user.uid), {
        email, username, displayName: username, bio: '', avatar: '',
        verified: username === 'moroz', createdAt: serverTimestamp()
      });
      toast('Аккаунт создан! Добро пожаловать 🌊', 'success');
    } else {
      const unameDoc = await getDoc(doc(db, 'usernames', username));
      if (!unameDoc.exists()) throw new Error('Ник не найден');
      const email = unameDoc.data().email;
      await signInWithEmailAndPassword(auth, email, password);
    }
  } catch (err) {
    authError.textContent = translateError(err);
  } finally {
    authSubmit.disabled = false;
    authSubmit.textContent = authMode === 'login' ? 'Войти' : 'Создать аккаунт';
  }
});

// ===== GOOGLE =====
googleBtn.addEventListener('click', async () => {
  authError.textContent = '';
  googleBtn.disabled = true;
  try {
    const provider = new GoogleAuthProvider();
    const result = await signInWithPopup(auth, provider);
    const user = result.user;

    const profileRef = doc(db, 'users', user.uid);
    const profileSnap = await getDoc(profileRef);

    if (!profileSnap.exists()) {
      let baseUsername = (user.email || 'user').split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '');
      if (baseUsername.length < 3) baseUsername = 'user' + Date.now().toString().slice(-4);

      let username = baseUsername;
      let counter = 1;
      while (true) {
        const unameDoc = await getDoc(doc(db, 'usernames', username));
        if (!unameDoc.exists()) break;
        username = baseUsername + counter;
        counter++;
        if (counter > 100) { username = baseUsername + Date.now().toString().slice(-4); break; }
      }

      await setDoc(doc(db, 'usernames', username), {
        email: user.email, uid: user.uid, createdAt: serverTimestamp()
      });
      await setDoc(profileRef, {
        email: user.email, username, displayName: user.displayName || username,
        bio: '', avatar: user.photoURL || '', verified: false,
        createdAt: serverTimestamp()
      });
    }
    toast('Добро пожаловать! 🌊', 'success');
  } catch (err) {
    if (err.code === 'auth/account-exists-with-different-credential') {
      authError.textContent = 'Этот email уже зарегистрирован через ник/пароль. Войдите через форму выше.';
    } else if (err.code !== 'auth/popup-closed-by-user') {
      authError.textContent = 'Ошибка Google-входа: ' + (err.message || err.code);
    }
  } finally {
    googleBtn.disabled = false;
  }
});

function translateError(err) {
  const code = err.code || '';
  const map = {
    'auth/wrong-password': 'Неверный пароль',
    'auth/invalid-credential': 'Неверный ник или пароль',
    'auth/weak-password': 'Пароль минимум 6 символов',
    'auth/too-many-requests': 'Слишком много попыток, подождите',
  };
  return map[code] || err.message || 'Ошибка входа';
}

// ===== СОСТОЯНИЕ АВТОРИЗАЦИИ =====
onAuthStateChanged(auth, async (user) => {
  if (user) {
    currentUser = user;
    authScreen.style.display = 'none';
    appScreen.style.display = 'flex';
    await loadMyProfile();
    userEmailEl.textContent = '@' + (myProfile.username || 'user');
    renderProfile();
    loadFeed();
  } else {
    currentUser = null;
    if (unsubscribeFeed) { unsubscribeFeed(); unsubscribeFeed = null; }
    appScreen.style.display = 'none';
    authScreen.style.display = 'grid';
    feedEl.innerHTML = ''; allPosts = []; myProfile = {};
  }
});

async function loadMyProfile() {
  if (!currentUser) return;
  const snap = await getDoc(doc(db, 'users', currentUser.uid));
  if (snap.exists()) myProfile = { ...snap.data() };
  else myProfile = { email: currentUser.email, username: '', displayName: '', bio: '', avatar: '' };
}

function renderProfile() {
  const name = myProfile.displayName || myProfile.username || 'Пользователь';
  if (myProfile.verified) profileName.innerHTML = escapeHtml(name) + ' ' + verifiedBadge();
  else profileName.textContent = name;
  profileBio.textContent = myProfile.bio || '';
  profileEmail.textContent = '@' + (myProfile.username || 'user');
  setAvatar(profileAvatar, myProfile);
  setAvatar(topAvatar, myProfile);
  renderProfileStats();
}

function renderProfileStats() {
  const mine = allPosts.filter((p) => p.uid === currentUser?.uid);
  statPosts.textContent = mine.length;
  statLikes.textContent = mine.reduce((sum, p) => sum + (Array.isArray(p.likes) ? p.likes.length : 0), 0);
  myPosts.innerHTML = '';
  mine.forEach((p) => myPosts.appendChild(buildPost(p)));
}

function switchView(name) {
  document.querySelectorAll('.view').forEach((v) => (v.style.display = 'none'));
  $('view-' + name).style.display = 'block';
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === name));

  if (name === 'chats') {
    const frame = document.getElementById('chats-frame');
    if (frame && !frame.dataset.loaded) {
      frame.src = 'https://artemvkmoroz-ux.github.io/azerta/';
      frame.dataset.loaded = '1';
    }
  }
}
document.querySelectorAll('[data-view]').forEach((btn) => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});

function loadFeed() {
  feedSkeleton.style.display = 'flex';
  feedEmpty.style.display = 'none';
  const q = query(collection(db, "posts"), orderBy("createdAt", "desc"));
  unsubscribeFeed = onSnapshot(q, (snapshot) => {
    allPosts = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
    feedSkeleton.style.display = 'none';
    renderFeed();
    renderProfileStats();
    if (searchInput.value.trim()) renderSearch(searchInput.value.trim());
  }, () => {
    feedSkeleton.style.display = 'none';
    toast('Ошибка загрузки ленты', 'error');
  });
}

function renderFeed() {
  feedEl.innerHTML = '';
  if (!allPosts.length) { feedEmpty.style.display = 'block'; return; }
  feedEmpty.style.display = 'none';
  allPosts.forEach((p) => feedEl.appendChild(buildPost(p)));
}

function buildPost(p) {
  const isOwner = currentUser && p.uid === currentUser.uid;
  const liked = currentUser && Array.isArray(p.likes) && p.likes.includes(currentUser.uid);
  const likesCount = Array.isArray(p.likes) ? p.likes.length : 0;
  const comments = Array.isArray(p.comments) ? p.comments : [];
  const authorName = p.displayName || p.username || 'Пользователь';
  const authorAvatar = p.avatar || '';
  const showVerifyBtn = isMoroz() && !isOwner;

  const el = document.createElement('article');
  el.className = 'post';
  el.innerHTML = `
    <div class="post-head">
      <div class="avatar">${authorAvatar ? `<img src="${authorAvatar}" alt="a">` : initial(authorName)}</div>
      <div class="post-meta">
        <div class="post-author">${escapeHtml(authorName)} ${p.verified ? verifiedBadge() : ''}</div>
        <div class="post-time">${timeAgo(p.createdAt)}</div>
      </div>
      ${showVerifyBtn ? `<button class="verify-btn ${p.verified ? 'revoke' : ''}">${p.verified ? '✕ Снять' : '✓ Выдать'}</button>` : ''}
      ${isOwner ? '<button class="delete-btn">Удалить</button>' : ''}
    </div>
    ${p.imageUrl ? `<img class="post-img" src="${p.imageUrl}" alt="post" onerror="this.style.display='none'">` : ''}
    <div class="post-body">
      ${p.caption ? `<p class="post-caption">${escapeHtml(p.caption)}</p>` : ''}
      <div class="post-actions">
        <button class="like-btn ${liked ? 'liked' : ''}">
          <span class="heart">${liked ? '❤️' : '🤍'}</span>
          <span class="like-count">${likesCount || ''}</span>
        </button>
        <button class="comment-toggle">💬 ${comments.length || ''}</button>
      </div>
      <div class="comments">
        <div class="comments-list">${comments.map((c) => `<div class="comment"><b>${escapeHtml(c.author || '')}</b> ${escapeHtml(c.text || '')}</div>`).join('')}</div>
        <form class="comment-form"><input type="text" placeholder="Комментарий..." maxlength="300" required><button type="submit">→</button></form>
      </div>
    </div>
  `;

  el.querySelector('.like-btn').addEventListener('click', async () => {
    if (!currentUser) return;
    const ref = doc(db, 'posts', p.id);
    if (liked) await updateDoc(ref, { likes: arrayRemove(currentUser.uid) });
    else await updateDoc(ref, { likes: arrayUnion(currentUser.uid) });
  });

  const commentsBox = el.querySelector('.comments');
  el.querySelector('.comment-toggle').addEventListener('click', () => commentsBox.classList.toggle('open'));
  el.querySelector('.comment-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = e.target.querySelector('input');
    const text = input.value.trim();
    if (!text) return;
    await updateDoc(doc(db, 'posts', p.id), {
      comments: arrayUnion({ author: myProfile.displayName || myProfile.username, text, at: Date.now() })
    });
    input.value = '';
  });

  const del = el.querySelector('.delete-btn');
  if (del) del.addEventListener('click', () => { pendingDeleteId = p.id; modal.style.display = 'grid'; });

  const vb = el.querySelector('.verify-btn');
  if (vb) vb.addEventListener('click', () => toggleVerify(p));

  return el;
}

async function toggleVerify(p) {
  try {
    const newVal = !p.verified;
    await updateDoc(doc(db, 'users', p.uid), { verified: newVal });
    const snap = await getDocs(query(collection(db, 'posts')));
    const updates = [];
    snap.forEach((d) => { if (d.data().uid === p.uid) updates.push(updateDoc(doc(db, 'posts', d.id), { verified: newVal })); });
    await Promise.all(updates);
    toast(newVal ? 'Галочка выдана ✓' : 'Галочка снята', 'success');
  } catch (_) { toast('Не удалось изменить верификацию', 'error'); }
}

imageFile.addEventListener('change', async () => {
  const file = imageFile.files[0];
  if (!file) return;
  try {
    selectedPostImage = await fileToCompressedDataURL(file, 900, 0.72);
    previewImg.src = selectedPostImage;
    previewImg.style.display = 'block';
    uploadPlaceholder.style.display = 'none';
  } catch (e) { toast(e.message, 'error'); }
});

postBtn.addEventListener('click', async () => {
  postError.textContent = '';
  if (!selectedPostImage) { postError.textContent = 'Выберите фото'; return; }
  postBtn.disabled = true; postBtn.textContent = 'Публикация...';
  try {
    await addDoc(collection(db, 'posts'), {
      imageUrl: selectedPostImage,
      caption: captionInput.value.trim(),
      email: currentUser.email,
      uid: currentUser.uid,
      displayName: myProfile.displayName || myProfile.username || '',
      username: myProfile.username || '',
      avatar: myProfile.avatar || '',
      verified: myProfile.verified || false,
      likes: [], comments: [],
      createdAt: serverTimestamp()
    });
    selectedPostImage = null; imageFile.value = ''; captionInput.value = '';
    previewImg.style.display = 'none'; uploadPlaceholder.style.display = 'grid';
    toast('Опубликовано 🌊', 'success');
    switchView('feed');
  } catch (e) {
    postError.textContent = e.message.includes('too large') ? 'Фото слишком большое (лимит 1 МБ)' : e.message;
  } finally {
    postBtn.disabled = false; postBtn.textContent = 'Опубликовать';
  }
});

searchInput.addEventListener('input', () => renderSearch(searchInput.value.trim()));
function renderSearch(term) {
  searchResults.innerHTML = '';
  if (!term) return;
  const q = term.toLowerCase();
  const found = allPosts.filter((p) =>
    (p.caption || '').toLowerCase().includes(q) ||
    (p.displayName || '').toLowerCase().includes(q) ||
    (p.username || '').toLowerCase().includes(q)
  );
  if (!found.length) { searchResults.innerHTML = `<p class="empty">Ничего не найдено</p>`; return; }
  found.forEach((p) => searchResults.appendChild(buildPost(p)));
}

function openSettings() {
  settingsName.value = myProfile.displayName || '';
  settingsBio.value = myProfile.bio || '';
  newPassword.value = '';
  setAvatar(settingsAvatar, myProfile);
  settingsModal.style.display = 'grid';
}
$('open-settings').addEventListener('click', openSettings);
$('edit-profile-btn').addEventListener('click', openSettings);
topAvatar.addEventListener('click', openSettings);
$('settings-close').addEventListener('click', () => (settingsModal.style.display = 'none'));

let newAvatarData = null;
avatarFile.addEventListener('change', async () => {
  const file = avatarFile.files[0];
  if (!file) return;
  try {
    newAvatarData = await fileToCompressedDataURL(file, 256, 0.8);
    settingsAvatar.innerHTML = `<img src="${newAvatarData}" alt="avatar">`;
  } catch (e) { toast(e.message, 'error'); }
});

$('settings-save').addEventListener('click', async () => {
  const ref = doc(db, 'users', currentUser.uid);
  const update = { displayName: settingsName.value.trim(), bio: settingsBio.value.trim() };
  if (newAvatarData) update.avatar = newAvatarData;
  try {
    await updateDoc(ref, update);
    myProfile = { ...myProfile, ...update };
    newAvatarData = null;
    renderProfile();
    const snap = await getDocs(query(collection(db, 'posts')));
    const updates = [];
    snap.forEach((d) => { if (d.data().uid === currentUser.uid) updates.push(updateDoc(doc(db, 'posts', d.id), { displayName: update.displayName, avatar: update.avatar || myProfile.avatar || '' })); });
    await Promise.all(updates);
    toast('Профиль сохранён', 'success');
    settingsModal.style.display = 'none';
  } catch (_) { toast('Не удалось сохранить профиль', 'error'); }
});

$('change-password').addEventListener('click', async () => {
  const pwd = newPassword.value;
  if (pwd.length < 6) { toast('Пароль минимум 6 символов', 'error'); return; }
  try {
    await updatePassword(currentUser, pwd);
    newPassword.value = '';
    toast('Пароль обновлён', 'success');
  } catch (e) { toast(translateError(e), 'error'); }
});

$('settings-logout').addEventListener('click', () => signOut(auth));

modalCancel.addEventListener('click', () => { modal.style.display = 'none'; pendingDeleteId = null; });
modalConfirm.addEventListener('click', async () => {
  if (pendingDeleteId) {
    try { await deleteDoc(doc(db, 'posts', pendingDeleteId)); toast('Пост удалён'); }
    catch (_) { toast('Не удалось удалить пост', 'error'); }
  }
  modal.style.display = 'none'; pendingDeleteId = null;
});

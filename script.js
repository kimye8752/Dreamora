let activeCategory = "All";
let chapterCount = 3;
let writingMode = "story";
let activeSection = 1;
const sectionDrafts = new Map();
const sectionTitles = new Map();
const sectionImages = new Map();
const publishedBooksKey = "dreamoraPublishedBooks";
const localChatsKey = "dreamoraLocalChats";
const storyDraftStorageKey = "dreamoraStoryDraft";
const scriptDraftStorageKey = "dreamoraScriptDraft";
const storyNotesStorageKey = "dreamoraStoryNotes";
const moviePlannerStoragePrefix = "dreamoraMoviePlanner:";
const savedBooksStoragePrefix = "dreamoraSavedBooks:";
const profileChangeInterval = 7 * 24 * 60 * 60 * 1000;
const passwordHashIterations = 310000;
const openCommentBookIds = new Set();
const openReplyCommentIds = new Set();
let activeConnectionList = "followers";
let anonymousReaderId;
let pendingProfilePhoto = null;
let chatUser = null;
let chatRooms = [];
let activeChatRoom = null;

function supportsSecurePasswordStorage() {
  return Boolean(window.isSecureContext && window.crypto?.subtle && window.crypto?.getRandomValues);
}

function encodeBase64(bytes) {
  return btoa(String.fromCharCode(...bytes));
}

async function derivePasswordHash(password, salt) {
  const key = await window.crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await window.crypto.subtle.deriveBits({
    name: "PBKDF2",
    salt,
    iterations: passwordHashIterations,
    hash: "SHA-256"
  }, key, 256);
  return encodeBase64(new Uint8Array(bits));
}

async function createPasswordCredentials(password) {
  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  return {
    passwordHash: await derivePasswordHash(password, salt),
    passwordSalt: encodeBase64(salt),
    passwordVersion: 1
  };
}

function constantTimeEqual(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

async function verifyAccountPassword(account, password) {
  if (account.passwordVersion === 1) {
    if (typeof account.passwordHash !== "string" || typeof account.passwordSalt !== "string") return false;
    const salt = Uint8Array.from(atob(account.passwordSalt), character => character.charCodeAt(0));
    if (salt.length !== 16) return false;
    const candidateHash = await derivePasswordHash(password, salt);
    return constantTimeEqual(candidateHash, account.passwordHash);
  }
  return !("passwordVersion" in account) &&
    !("passwordHash" in account) &&
    !("passwordSalt" in account) &&
    typeof account.password === "string" &&
    account.password === password;
}

function getPublishedBooks() {
  try {
    return JSON.parse(localStorage.getItem(publishedBooksKey) || "[]");
  } catch {
    return [];
  }
}

function getReaderId() {
  const account = getCurrentAccount();
  if (account?.email) return `account:${account.email.toLowerCase()}`;
  if (!anonymousReaderId) {
    anonymousReaderId = localStorage.getItem("dreamoraGuestReaderId");
    if (!anonymousReaderId) {
      anonymousReaderId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      localStorage.setItem("dreamoraGuestReaderId", anonymousReaderId);
    }
  }
  return `guest:${anonymousReaderId}`;
}

function getBookAuthorId(book) {
  if (book.authorId) return String(book.authorId);
  const authorName = String(book.author || "Guest Writer").trim().toLowerCase();
  const account = getAccounts().find(item => item.name?.trim().toLowerCase() === authorName);
  return account?.email
    ? `account:${account.email.toLowerCase()}`
    : `legacy-author:${authorName}`;
}

function getReaderDisplayName(readerId, fallback = "Reader") {
  if (readerId === getReaderId()) return getCurrentAccount()?.name || fallback;
  if (readerId.startsWith("account:")) {
    const email = readerId.slice("account:".length);
    const account = getAccounts().find(item => item.email?.toLowerCase() === email);
    if (account?.name) return account.name;
  }
  const relation = getFollowRelations().find(item => item.followerId === readerId || item.followedId === readerId);
  if (relation) {
    return (relation.followerId === readerId ? relation.followerName : relation.followedName) || fallback;
  }
  const book = getPublishedBooks().find(item => getBookAuthorId(item) === readerId);
  return book?.author || fallback;
}

function getFollowRelations() {
  try {
    const relations = JSON.parse(localStorage.getItem("dreamoraFollows") || "[]");
    return Array.isArray(relations) ? relations : [];
  } catch {
    return [];
  }
}

function saveFollowRelations(relations) {
  try {
    localStorage.setItem("dreamoraFollows", JSON.stringify(relations));
    return true;
  } catch {
    showToast("Could not save your following list");
    return false;
  }
}

function isFollowingAuthor(authorId, readerId = getReaderId()) {
  return getFollowRelations().some(item => item.followerId === readerId && item.followedId === authorId);
}

function getConnections(readerId, type) {
  const relations = getFollowRelations();
  let ids = [];
  if (type === "following") {
    ids = relations.filter(item => item.followerId === readerId).map(item => item.followedId);
  } else if (type === "friends") {
    const following = new Set(relations.filter(item => item.followerId === readerId).map(item => item.followedId));
    ids = relations.filter(item => item.followedId === readerId && following.has(item.followerId)).map(item => item.followerId);
  } else {
    ids = relations.filter(item => item.followedId === readerId).map(item => item.followerId);
  }
  return [...new Set(ids)].filter(id => id !== readerId).map(id => ({
    id,
    name: getReaderDisplayName(id, "Reader")
  }));
}

function getNotifications() {
  try {
    const notifications = JSON.parse(localStorage.getItem("dreamoraNotifications") || "[]");
    return Array.isArray(notifications) ? notifications : [];
  } catch {
    return [];
  }
}

function saveNotifications(notifications) {
  try {
    localStorage.setItem("dreamoraNotifications", JSON.stringify(notifications));
    return true;
  } catch {
    showToast("Could not save notifications");
    return false;
  }
}

function updateNotificationCount() {
  const badge = document.getElementById("notificationCount");
  if (!badge) return;
  const readerId = getReaderId();
  const unread = getNotifications().filter(item => item.recipientId === readerId && !item.read).length;
  badge.textContent = unread > 99 ? "99+" : String(unread);
  badge.hidden = unread === 0;
  document.getElementById("notificationsButton")?.setAttribute("aria-label", unread
    ? `${unread} unread notifications`
    : "Notifications");
}

function addNotification(recipientId, type, details = {}) {
  const actorId = getReaderId();
  if (!recipientId || recipientId === actorId) return;
  const notifications = getNotifications();
  notifications.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    recipientId,
    actorId,
    actorName: getCurrentAccount()?.name || "Reader",
    type,
    bookId: details.bookId == null ? null : String(details.bookId),
    bookTitle: details.bookTitle || "",
    createdAt: new Date().toISOString(),
    read: false
  });
  if (saveNotifications(notifications.slice(0, 500))) updateNotificationCount();
}

function toggleFollowAuthor(authorId, authorName) {
  const readerId = getReaderId();
  if (!authorId || authorId === readerId) return;
  const relations = getFollowRelations();
  const existingIndex = relations.findIndex(item => item.followerId === readerId && item.followedId === authorId);
  if (existingIndex >= 0) {
    relations.splice(existingIndex, 1);
    if (!saveFollowRelations(relations)) return;
    showToast(`Unfollowed ${authorName}`);
  } else {
    relations.push({
      followerId: readerId,
      followerName: getCurrentAccount()?.name || "Reader",
      followedId: authorId,
      followedName: authorName || getReaderDisplayName(authorId, "Writer"),
      followedAt: new Date().toISOString()
    });
    if (!saveFollowRelations(relations)) return;
    addNotification(authorId, "follow");
    showToast(`Following ${authorName}`);
  }
  renderBooks(document.getElementById("searchInput").value);
  renderProfileConnections(activeConnectionList);
}

function notificationMessage(notification) {
  const actor = notification.actorName || "Reader";
  const title = notification.bookTitle || "your novel";
  if (notification.type === "follow") return `${actor} started following you.`;
  if (notification.type === "like") return `${actor} liked "${title}".`;
  if (notification.type === "reply") return `${actor} replied to your comment on "${title}".`;
  return `${actor} commented on "${title}".`;
}

function renderNotifications() {
  const list = document.getElementById("notificationsList");
  if (!list) return;
  const readerId = getReaderId();
  const notifications = getNotifications().filter(item => item.recipientId === readerId);
  const markReadButton = document.getElementById("markNotificationsRead");
  markReadButton.hidden = !notifications.some(item => !item.read);
  if (!notifications.length) {
    list.innerHTML = '<p class="notifications-empty" data-no-edit>No notifications yet.</p>';
    translatePage(currentLanguage);
    return;
  }
  list.innerHTML = notifications.map(item => `
    <button class="notification-item${item.read ? "" : " unread"}" type="button" data-open-notification="${escapeHtml(item.id)}">
      <span class="notification-icon"><i data-lucide="${item.type === "follow" ? "user-round-plus" : item.type === "like" ? "heart" : "message-circle"}"></i></span>
      <span class="notification-copy">${escapeHtml(notificationMessage(item))}<small data-no-edit>${escapeHtml(new Date(item.createdAt).toLocaleString())}</small></span>
      ${item.read ? "" : '<span class="notification-unread-dot" aria-label="Unread"></span>'}
    </button>
  `).join("");
  window.lucide?.createIcons?.();
  translatePage(currentLanguage);
}

function renderProfileConnections(type = activeConnectionList) {
  activeConnectionList = type;
  const list = document.getElementById("profileConnectionsList");
  if (!list) return;
  const readerId = getReaderId();
  const followers = getConnections(readerId, "followers");
  const following = getConnections(readerId, "following");
  const friends = getConnections(readerId, "friends");
  document.getElementById("profileFollowerCount").textContent = String(followers.length);
  document.getElementById("profileFollowingCount").textContent = String(following.length);
  document.getElementById("profileFriendCount").textContent = String(friends.length);
  document.querySelectorAll("[data-connection-list]").forEach(button => {
    button.classList.toggle("active", button.dataset.connectionList === type);
    button.setAttribute("aria-pressed", String(button.dataset.connectionList === type));
  });
  const connections = getConnections(readerId, type);
  if (!connections.length) {
    const emptyMessage = type === "followers"
      ? "No followers yet."
      : type === "following" ? "Not following anyone yet." : "No friends yet.";
    list.innerHTML = `<p class="connections-empty" data-no-edit>${escapeHtml(emptyMessage)}</p>`;
    translatePage(currentLanguage);
    return;
  }
  list.innerHTML = connections.map(person => {
    const followingPerson = isFollowingAuthor(person.id, readerId);
    const name = person.name || "Reader";
    return `
      <div class="connection-item">
        <span class="connection-avatar">${escapeHtml(name.trim().charAt(0).toUpperCase() || "R")}</span>
        <strong data-no-translate data-no-edit>${escapeHtml(name)}</strong>
        ${followingPerson ? '<span class="connection-friend">Friend</span>' : ""}
        <button type="button" class="connection-follow-button" data-follow-author="${escapeHtml(person.id)}" data-follow-name="${escapeHtml(name)}">${followingPerson ? "Following" : "Follow"}</button>
      </div>
    `;
  }).join("");
  translatePage(currentLanguage);
}

function openNotification(notificationId) {
  const notifications = getNotifications();
  const notification = notifications.find(item => item.id === notificationId && item.recipientId === getReaderId());
  if (!notification) return;
  notification.read = true;
  if (!saveNotifications(notifications)) return;
  updateNotificationCount();
  renderNotifications();
  if (notification.bookId) {
    openCommentBookIds.add(notification.bookId);
    showView("store");
    renderBooks(document.getElementById("searchInput").value);
    const panel = [...document.querySelectorAll("[data-comment-panel]")].find(item => item.dataset.commentPanel === notification.bookId);
    panel?.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  openProfile();
  renderProfileConnections("followers");
}

function getSavedBooksStorageKey() {
  return `${savedBooksStoragePrefix}${getReaderId()}`;
}

function getSavedBookIds() {
  try {
    const savedIds = JSON.parse(localStorage.getItem(getSavedBooksStorageKey()) || "[]");
    return Array.isArray(savedIds) ? savedIds : [];
  } catch {
    return [];
  }
}

function savePublishedBooks(books) {
  try {
    localStorage.setItem(publishedBooksKey, JSON.stringify(books));
    return true;
  } catch {
    showToast("Could not save this change");
    return false;
  }
}

function renderSavedBooks() {
  const grid = document.getElementById("savedBooksGrid");
  if (!grid) return;
  const savedIds = new Set(getSavedBookIds().map(String));
  const savedBooks = getPublishedBooks().filter(book => savedIds.has(String(book.id)));
  if (!savedBooks.length) {
    grid.innerHTML = '<p class="saved-books-empty">No books saved yet. Save a novel from Read Books to find it here.</p>';
    translatePage(currentLanguage);
    return;
  }
  grid.innerHTML = savedBooks.map(book => `
    <article class="saved-book-card">
      <div class="saved-book-cover"><i data-lucide="book-heart"></i></div>
      <div class="saved-book-info">
        <h3>${escapeHtml(book.title || "Untitled Novel")}</h3>
        <p>${escapeHtml(book.author || "Guest Writer")}</p>
        <button type="button" class="saved-book-remove" data-remove-saved-book="${escapeHtml(String(book.id))}">Remove from saved</button>
      </div>
    </article>
  `).join("");
  window.lucide?.createIcons?.();
  translatePage(currentLanguage);
}

function updateSavedBooks(bookId, shouldSave) {
  const ids = getSavedBookIds();
  const existingIndex = ids.findIndex(id => String(id) === String(bookId));
  if (shouldSave && existingIndex === -1) ids.push(bookId);
  if (!shouldSave && existingIndex !== -1) ids.splice(existingIndex, 1);
  try {
    localStorage.setItem(getSavedBooksStorageKey(), JSON.stringify(ids));
  } catch {
    showToast("Could not save your reading list");
    return false;
  }
  return true;
}

function updatePublishedBook(bookId, update) {
  const books = getPublishedBooks();
  const book = books.find(item => String(item.id) === String(bookId));
  if (!book) return false;
  update(book);
  return savePublishedBooks(books);
}

function toggleBookLike(bookId) {
  const readerId = getReaderId();
  const book = getPublishedBooks().find(item => String(item.id) === String(bookId));
  if (!book) return;
  const likedBy = Array.isArray(book.likedBy) ? book.likedBy : [];
  const isNewLike = !likedBy.includes(readerId);
  const updated = updatePublishedBook(bookId, book => {
    const bookLikes = Array.isArray(book.likedBy) ? book.likedBy : [];
    const existingIndex = bookLikes.indexOf(readerId);
    if (existingIndex === -1) bookLikes.push(readerId);
    else bookLikes.splice(existingIndex, 1);
    book.likedBy = bookLikes;
  });
  if (!updated) return;
  if (isNewLike) addNotification(getBookAuthorId(book), "like", { bookId: book.id, bookTitle: book.title });
  renderBooks(document.getElementById("searchInput").value);
}

function ensureCommentMetadata(book) {
  if (!Array.isArray(book.comments)) book.comments = [];
  let changed = false;
  book.comments.forEach((comment, index) => {
    if (!comment.id) {
      comment.id = `legacy-${book.id}-${index}`;
      changed = true;
    }
    if (!comment.authorId) {
      const account = getAccounts().find(item => item.name?.trim().toLowerCase() === String(comment.author || "").trim().toLowerCase());
      comment.authorId = account?.email ? `account:${account.email.toLowerCase()}` : null;
      changed = true;
    }
    if (!Object.prototype.hasOwnProperty.call(comment, "parentId")) {
      comment.parentId = null;
      changed = true;
    }
  });
  return changed;
}

function renderBookComment(comment, bookId, depth = 0) {
  const replyId = escapeHtml(String(comment.id));
  const replyForm = openReplyCommentIds.has(replyId)
    ? `
      <form class="book-comment-form reply-form" data-comment-form="${escapeHtml(String(bookId))}" data-parent-id="${replyId}">
        <textarea name="comment" rows="2" maxlength="1000" placeholder="Write a reply..." aria-label="Write a reply" required></textarea>
        <button type="submit" class="primary-button"><i data-lucide="send"></i><span>Reply</span></button>
      </form>
    `
    : "";
  return `
    <article class="book-comment${depth ? " book-comment-reply" : ""}">
      <strong data-no-translate data-no-edit>${escapeHtml(comment.author || "Reader")}</strong>
      <p data-no-translate data-no-edit>${escapeHtml(comment.text || "")}</p>
      <button type="button" class="comment-reply-button" data-reply-comment="${replyId}">Reply</button>
    </article>
    ${replyForm}
  `;
}

function renderBookThread(comment, comments, bookId, depth = 0) {
  const replies = comments.filter(reply => String(reply.parentId) === String(comment.id));
  return `
    <div class="book-comment-thread${depth ? " nested-comment-thread" : ""}">
      ${renderBookComment(comment, bookId, depth)}
      ${replies.map(reply => renderBookThread(reply, comments, bookId, depth + 1)).join("")}
    </div>
  `;
}

function postBookComment(bookId, text, parentId = null) {
  const account = getCurrentAccount();
  const books = getPublishedBooks();
  const book = books.find(item => String(item.id) === String(bookId));
  if (!book) return;
  ensureCommentMetadata(book);
  const parent = parentId ? book.comments.find(item => String(item.id) === String(parentId)) : null;
  if (parentId && !parent) {
    showToast("The comment you are replying to could not be found.");
    return;
  }
  const authorId = getReaderId();
  const authorName = account?.name || "Reader";
  const comment = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    authorId,
    parentId: parent ? String(parent.id) : null,
    author: authorName,
    text,
    createdAt: new Date().toISOString()
  };
  book.comments.push(comment);
  if (!savePublishedBooks(books)) return;

  const bookAuthorId = getBookAuthorId(book);
  if (parent) {
    addNotification(parent.authorId, "reply", { bookId: book.id, bookTitle: book.title });
    if (bookAuthorId !== parent.authorId) {
      addNotification(bookAuthorId, "comment", { bookId: book.id, bookTitle: book.title });
    }
    openReplyCommentIds.delete(String(parent.id));
  } else {
    addNotification(bookAuthorId, "comment", { bookId: book.id, bookTitle: book.title });
  }
  openCommentBookIds.add(String(bookId));
  renderBooks(document.getElementById("searchInput").value);
}

function toggleBookSavedState(bookId) {
  const ids = getSavedBookIds();
  const isSaved = ids.some(id => String(id) === String(bookId));
  if (!updateSavedBooks(bookId, !isSaved)) return;
  renderBooks(document.getElementById("searchInput").value);
  renderSavedBooks();
  showToast(isSaved ? "Removed from saved books" : "Saved for later");
}

function publishCurrentNovel() {
  if (writingMode !== "story") {
    showToast("Publish a novel from the novel writer");
    return;
  }

  const title = document.getElementById("manuscriptTitle").textContent.trim();
  const sections = getDocumentSections();
  const content = sections.map(section => `${section.title}\n\n${section.content}`).join("\n\n").trim();
  if (!content) {
    showToast("Write something before publishing");
    return;
  }

  const account = getCurrentAccount();
  const published = getPublishedBooks();
  const novelTitle = title && title !== "Untitled Novel"
    ? title
    : sections.find(section => section.title)?.title || "Untitled Novel";
  published.unshift({
    id: Date.now(),
    title: novelTitle,
    author: account?.name || "Guest Writer",
    authorId: getReaderId(),
    category: "Fiction",
    content,
    publishedAt: new Date().toISOString()
  });
  if (!savePublishedBooks(published)) return;
  renderBooks();
  showToast(`"${novelTitle}" published to Read Books`);
  showView("store");
}

function sectionTitle(index) {
  const savedTitle = sectionTitles.get(`${writingMode}:${index}`);
  if (savedTitle) return savedTitle;
  if (writingMode === "script") {
    const names = ["One", "Two", "Three"];
    return `Act ${names[index - 1] || index}`;
  }
  const names = ["One", "Two", "Three"];
  return `Chapter ${names[index - 1] || index}`;
}

function currentSectionKey() {
  return `${writingMode}:${activeSection}`;
}

function renderSectionImages() {
  const container = document.getElementById("imageAttachments");
  if (!container) return;
  const images = sectionImages.get(currentSectionKey()) || [];
  container.replaceChildren();
  container.hidden = images.length === 0;

  images.forEach((image, index) => {
    const figure = document.createElement("figure");
    figure.className = "image-attachment";
    figure.draggable = true;
    figure.dataset.imageIndex = String(index);
    const preview = document.createElement("img");
    preview.src = image.url;
    preview.alt = image.file.name;
    const caption = document.createElement("figcaption");
    const filename = document.createElement("span");
    filename.textContent = image.file.name;
    const controls = document.createElement("div");
    controls.className = "image-attachment-controls";
    const moveEarlierButton = document.createElement("button");
    moveEarlierButton.type = "button";
    moveEarlierButton.dataset.moveImage = String(index - 1);
    moveEarlierButton.disabled = index === 0;
    moveEarlierButton.setAttribute("aria-label", `Move photo earlier: ${image.file.name}`);
    moveEarlierButton.innerHTML = '<i data-lucide="arrow-left"></i>';
    const moveLaterButton = document.createElement("button");
    moveLaterButton.type = "button";
    moveLaterButton.dataset.moveImage = String(index + 1);
    moveLaterButton.disabled = index === images.length - 1;
    moveLaterButton.setAttribute("aria-label", `Move photo later: ${image.file.name}`);
    moveLaterButton.innerHTML = '<i data-lucide="arrow-right"></i>';
    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.dataset.removeImage = String(index);
    removeButton.setAttribute("aria-label", `Remove photo: ${image.file.name}`);
    removeButton.innerHTML = '<i data-lucide="trash-2"></i>';
    controls.append(moveEarlierButton, moveLaterButton, removeButton);
    caption.append(filename, controls);
    figure.append(preview, caption);
    container.appendChild(figure);
  });
  window.lucide?.createIcons?.();
  translatePage(currentLanguage);
}

function moveSectionImage(fromIndex, toIndex) {
  const images = sectionImages.get(currentSectionKey()) || [];
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= images.length ||
    toIndex >= images.length ||
    fromIndex === toIndex
  ) return;
  const [image] = images.splice(fromIndex, 1);
  images.splice(toIndex, 0, image);
  sectionImages.set(currentSectionKey(), images);
  renderSectionImages();
}

function clearSectionImages() {
  sectionImages.forEach(images => images.forEach(image => URL.revokeObjectURL(image.url)));
  sectionImages.clear();
}

function moviePlannerStorageKey() {
  const account = getCurrentAccount();
  return `${moviePlannerStoragePrefix}${account?.email || "guest"}`;
}

function loadMoviePlanner() {
  let planner = {};
  try {
    planner = JSON.parse(localStorage.getItem(moviePlannerStorageKey()) || "{}");
  } catch {
    showToast("Could not load movie planner notes");
  }
  document.getElementById("movieBrainstorm").value = planner.brainstorm || "";
  document.getElementById("moviePrompt").value = planner.prompt || "";
  document.getElementById("movieStoryDraft").value = planner.storyDraft || "";
  document.getElementById("movieStructure").value = planner.structure === "five-act" ? "five-act" : "three-act";
  updateMovieDraftControls();
  updateMovieStructureSummary();
}

function saveMoviePlanner() {
  const planner = {
    brainstorm: document.getElementById("movieBrainstorm").value,
    prompt: document.getElementById("moviePrompt").value,
    storyDraft: document.getElementById("movieStoryDraft").value,
    structure: document.getElementById("movieStructure").value
  };
  try {
    localStorage.setItem(moviePlannerStorageKey(), JSON.stringify(planner));
  } catch {
    showToast("Could not save movie planner notes");
  }
}

function updateMovieDraftControls() {
  const draft = document.getElementById("movieStoryDraft").value.trim();
  document.getElementById("insertMovieStoryDraftButton").disabled = !draft;
}

async function generateMovieStory() {
  const prompt = document.getElementById("moviePrompt").value.trim();
  const brainstorm = document.getElementById("movieBrainstorm").value.trim();
  const status = document.getElementById("movieStoryStatus");
  const button = document.getElementById("generateMovieStoryButton");
  if (!prompt && !brainstorm) {
    status.textContent = translateUiText("Add your movie idea or prompt before generating a draft.");
    return;
  }

  button.disabled = true;
  status.textContent = translateUiText("Generating story draft with Gemini...");
  try {
    const response = await fetch("/api/generate-story", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt,
        brainstorm,
        structure: document.getElementById("movieStructure").value
      })
    });
    let result;
    try {
      result = await response.json();
    } catch (error) {
      console.error("Could not read the story-generation response.", error);
      status.textContent = translateUiText("The story service returned an invalid response.");
      return;
    }

    if (!response.ok) {
      status.textContent = translateUiText(
        typeof result?.error === "string" ? result.error : "Gemini could not generate a story. Check your API key and quota."
      );
      return;
    }
    if (typeof result?.story !== "string" || !result.story.trim()) {
      status.textContent = translateUiText("The story service returned an invalid response.");
      return;
    }

    document.getElementById("movieStoryDraft").value = result.story.trim();
    saveMoviePlanner();
    updateMovieDraftControls();
    status.textContent = translateUiText("Story draft generated. Review it before adding it to the screenplay.");
  } catch (error) {
    console.error("Could not reach the Dreamora story service.", error);
    status.textContent = translateUiText("Could not reach the story service. Start the local server and open http://127.0.0.1:8000.");
  } finally {
    button.disabled = false;
  }
}

function insertMovieStoryDraft() {
  const story = document.getElementById("movieStoryDraft").value.trim();
  if (!story) {
    updateMovieDraftControls();
    return;
  }

  const area = document.getElementById("writingArea");
  const existingText = area.value.trimEnd();
  area.value = `${existingText}${existingText ? "\n\n" : ""}${story}`;
  saveActiveSection();
  updateWordCount();
  document.getElementById("movieStoryStatus").textContent = translateUiText("Story draft added to the current act.");
}

function updateMovieStructureSummary() {
  const summary = document.getElementById("movieStructure").value === "five-act"
    ? "Setup, rising action, turning point, crisis, and resolution."
    : "Setup, confrontation, and resolution.";
  document.getElementById("movieStructureSummary").textContent = summary;
  translatePage(currentLanguage);
}

function selectWriterTool(tool) {
  document.querySelectorAll(".writer-tools-tab").forEach(button => {
    button.classList.toggle("active", button.dataset.writerTool === tool);
    button.setAttribute("aria-selected", String(button.dataset.writerTool === tool));
  });
  document.getElementById("storyNotesPanel").hidden = tool !== "notes";
  document.getElementById("moviePlannerPanel").hidden = tool !== "planner";
}

function updateWriterToolVisibility() {
  const plannerTab = document.getElementById("moviePlannerTab");
  plannerTab.hidden = writingMode !== "script";
  if (writingMode !== "script") selectWriterTool("notes");
}

function movieStructureText(structure) {
  const threeActOutline = [
    "ACT I — SETUP",
    "Opening image",
    "Introduce the protagonist and their goal",
    "Inciting incident",
    "Decision that starts the journey",
    "ACT II — CONFRONTATION",
    "Escalating obstacles",
    "Midpoint revelation",
    "Stakes rise",
    "Lowest point",
    "ACT III — RESOLUTION",
    "Final confrontation",
    "Climax",
    "Resolution"
  ];
  const fiveActOutline = [
    "ACT I — SETUP",
    "Introduce the world and protagonist",
    "Inciting incident",
    "ACT II — RISING ACTION",
    "First major obstacle",
    "ACT III — TURNING POINT",
    "Midpoint revelation",
    "ACT IV — CRISIS",
    "Stakes reach their peak",
    "ACT V — RESOLUTION",
    "Final confrontation",
    "Resolution"
  ];
  const outline = structure === "five-act" ? fiveActOutline : threeActOutline;
  return outline.map(line => translateUiText(line)).join("\n");
}

function insertMovieStructure() {
  const area = document.getElementById("writingArea");
  const insertion = `\n\n${movieStructureText(document.getElementById("movieStructure").value)}\n`;
  area.setRangeText(insertion, area.value.length, area.value.length, "end");
  area.focus();
  saveActiveSection();
  updateWordCount();
  showToast("Structure inserted into script");
}

function configureWritingMode(mode) {
  saveActiveSection();
  writingMode = mode;
  document.querySelector(".writer-shell").classList.toggle("script-mode", mode === "script");
  document.getElementById("storyToolbar").hidden = mode === "script";
  document.getElementById("screenplayToolbar").hidden = mode !== "script";
  document.getElementById("screenplayTitlePage").hidden = mode !== "script";
  document.getElementById("publishFromWriterButton").hidden = mode === "script";
  document.getElementById("manuscriptTitle").textContent = mode === "script" ? "Untitled Movie Script" : "Untitled Novel";
  document.querySelector("#addChapter").innerHTML = `<i data-lucide="plus"></i> Add ${mode === "script" ? "act" : "chapter"}`;

  if (mode === "story") loadStoryDrafts();
  else loadScriptDrafts();
  loadStoryNotes();
  if (mode === "script") loadMoviePlanner();

  document.querySelectorAll(".chapter").forEach(chapter => {
    const index = Number(chapter.dataset.chapter);
    chapter.querySelector("strong").textContent = sectionTitle(index);
  });

  let activeChapter = document.querySelector(`.chapter[data-chapter="${activeSection}"]`);
  if (!activeChapter) activeChapter = document.querySelector(".chapter");
  document.querySelectorAll(".chapter").forEach(chapter => chapter.classList.remove("active"));
  activeChapter?.classList.add("active");
  if (activeChapter) {
    activeSection = Number(activeChapter.dataset.chapter);
    document.getElementById("chapterTitleInput").value = sectionTitle(activeSection);
    document.getElementById("writingArea").value = sectionDrafts.get(`${writingMode}:${activeSection}`) || "";
    updateWordCount();
  }
  renderSectionImages();
  updateWriterToolVisibility();
  window.lucide?.createIcons?.();
  translatePage(currentLanguage);
}

function saveActiveSection() {
  const area = document.getElementById("writingArea");
  if (area) sectionDrafts.set(`${writingMode}:${activeSection}`, area.value);
}

function restoreDraftSections(saved, mode) {
  if (!saved || !Array.isArray(saved.sections)) return;
  for (const key of sectionDrafts.keys()) {
    if (key.startsWith(`${mode}:`)) sectionDrafts.delete(key);
  }
  for (const key of sectionTitles.keys()) {
    if (key.startsWith(`${mode}:`)) sectionTitles.delete(key);
  }
  saved.sections.forEach(section => {
    const number = Number(section.number);
    if (!Number.isInteger(number)) return;
    sectionDrafts.set(`${mode}:${number}`, String(section.content || ""));
    sectionTitles.set(`${mode}:${number}`, String(section.title || sectionTitle(number)));
  });
  const chapterList = document.getElementById("chapterList");
  chapterList.replaceChildren();
  const numbers = saved.sections.map(section => Number(section.number)).filter(Number.isInteger);
  const restoredNumbers = numbers.length ? numbers : [1];
  restoredNumbers.forEach(number => {
    chapterList.appendChild(createSectionButton(number, sectionTitle(number)));
  });
  chapterCount = Math.max(3, ...restoredNumbers);
  const active = Number(saved.activeSection);
  activeSection = restoredNumbers.includes(active) ? active : restoredNumbers[0];
}

function saveStoryDrafts() {
  if (writingMode !== "story") return;
  saveActiveSection();
  const sections = [...document.querySelectorAll(".chapter")].map(chapter => ({
    number: Number(chapter.dataset.chapter),
    title: chapter.querySelector("strong").textContent,
    content: sectionDrafts.get(`story:${chapter.dataset.chapter}`) || ""
  }));
  try {
    localStorage.setItem(storyDraftStorageKey, JSON.stringify({ activeSection, sections }));
  } catch (error) {
    console.error("Could not save the novel draft.", error);
    showToast("Could not save the novel draft.");
  }
}

function loadStoryDrafts() {
  try {
    const saved = JSON.parse(localStorage.getItem(storyDraftStorageKey) || "null");
    restoreDraftSections(saved, "story");
  } catch {
    localStorage.removeItem(storyDraftStorageKey);
  }
}

function saveScriptDrafts() {
  if (writingMode !== "script") return;
  saveActiveSection();
  const sections = [...document.querySelectorAll(".chapter")].map(chapter => ({
    number: Number(chapter.dataset.chapter),
    title: chapter.querySelector("strong").textContent,
    content: sectionDrafts.get(`script:${chapter.dataset.chapter}`) || ""
  }));
  try {
    localStorage.setItem(scriptDraftStorageKey, JSON.stringify({
      activeSection,
      sections
    }));
  } catch (error) {
    console.error("Could not save the Khmer screenplay draft.", error);
    showToast("Could not save the screenplay draft.");
  }
}

function loadScriptDrafts() {
  try {
    const saved = JSON.parse(localStorage.getItem(scriptDraftStorageKey) || "null");
    restoreDraftSections(saved, "script");
  } catch {
    localStorage.removeItem(scriptDraftStorageKey);
  }
}

function saveStoryNotes() {
  try {
    localStorage.setItem(storyNotesStorageKey, document.getElementById("storyNotes").value);
  } catch (error) {
    console.error("Could not save story notes.", error);
    showToast("Could not save story notes.");
  }
}

function loadStoryNotes() {
  try {
    document.getElementById("storyNotes").value = localStorage.getItem(storyNotesStorageKey) || "";
  } catch {
    document.getElementById("storyNotes").value = "";
  }
}

function getDocumentSections() {
  saveActiveSection();
  return [...document.querySelectorAll(".chapter")].map(chapter => {
    const index = Number(chapter.dataset.chapter);
    const isActive = index === activeSection;
    return {
      title: isActive ? document.getElementById("chapterTitleInput").value || sectionTitle(index) : chapter.querySelector("strong").textContent,
      content: sectionDrafts.get(`${writingMode}:${index}`) || ""
    };
  });
}

function getScreenplayTitlePage() {
  return {
    title: document.getElementById("screenplayTitle").value.trim(),
    author: document.getElementById("screenplayAuthor").value.trim(),
    date: document.getElementById("screenplayDate").value
  };
}

function documentFileName(extension) {
  const title = writingMode === "script"
    ? getScreenplayTitlePage().title || document.getElementById("manuscriptTitle").textContent
    : document.getElementById("manuscriptTitle").textContent;
  const safeTitle = title.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "dreamora-document";
  return `${safeTitle}.${extension}`;
}

async function saveDocumentWithPicker(blob, extension, filename) {
  const mimeType = blob.type.split(";")[0] || "application/octet-stream";
  let fileHandle;
  try {
    fileHandle = await window.showSaveFilePicker({
      suggestedName: filename,
      types: [{
        description: `${extension.toUpperCase()} document`,
        accept: { [mimeType]: [`.${extension}`] }
      }]
    });
  } catch (error) {
    if (error?.name === "AbortError") return "cancelled";
    console.error("Could not open the document save dialog.", error);
    return "fallback";
  }

  let writable;
  try {
    writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();
    return "saved";
  } catch (error) {
    if (writable) {
      try {
        await writable.abort();
      } catch (abortError) {
        console.error("Could not abort the incomplete document save.", abortError);
      }
    }
    console.error("Could not write the exported document using the save dialog.", error);
    return "fallback";
  }
}

function triggerDocumentDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function downloadDocumentBlob(blob, extension) {
  const filename = documentFileName(extension);
  if (typeof window.showSaveFilePicker === "function") {
    const result = await saveDocumentWithPicker(blob, extension, filename);
    if (result !== "fallback") return result;
    triggerDocumentDownload(blob, filename);
    showToast("Save dialog unavailable. Downloading with browser settings instead.");
    return "fallback";
  }
  triggerDocumentDownload(blob, filename);
  return "downloaded";
}

function crc32(bytes) {
  let crc = 0xFFFFFFFF;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xEDB88320 : 0);
    }
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function createStoredZip(entries) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let localOffset = 0;

  entries.forEach(entry => {
    const name = encoder.encode(entry.name);
    const content = encoder.encode(entry.content);
    const checksum = crc32(content);
    const localHeader = new Uint8Array(30 + name.length);
    const localView = new DataView(localHeader.buffer);
    localView.setUint32(0, 0x04034B50, true);
    localView.setUint16(4, 20, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, content.length, true);
    localView.setUint32(22, content.length, true);
    localView.setUint16(26, name.length, true);
    localHeader.set(name, 30);
    localParts.push(localHeader, content);

    const centralHeader = new Uint8Array(46 + name.length);
    const centralView = new DataView(centralHeader.buffer);
    centralView.setUint32(0, 0x02014B50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, content.length, true);
    centralView.setUint32(24, content.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint32(42, localOffset, true);
    centralHeader.set(name, 46);
    centralParts.push(centralHeader);
    localOffset += localHeader.length + content.length;
  });

  const centralDirectorySize = centralParts.reduce((size, part) => size + part.length, 0);
  const endRecord = new Uint8Array(22);
  const endView = new DataView(endRecord.buffer);
  endView.setUint32(0, 0x06054B50, true);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, centralDirectorySize, true);
  endView.setUint32(16, localOffset, true);

  return new Blob([...localParts, ...centralParts, endRecord], {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  });
}

function escapeWordXmlText(text) {
  return String(text)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function wordParagraph(text, style = "", language = "en-US") {
  if (!text) return "<w:p/>";
  const styleMarkup = style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : "";
  return `<w:p>${styleMarkup}<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Noto Sans Khmer" w:cs="Noto Sans Khmer"/><w:lang w:val="${language}"/></w:rPr><w:t xml:space="preserve">${escapeWordXmlText(text)}</w:t></w:r></w:p>`;
}

function wordTextParagraphs(text, language) {
  return String(text).split(/\r\n|\r|\n/).map(line => wordParagraph(line, "", language)).join("");
}

function createWordDocument() {
  const title = document.getElementById("manuscriptTitle").textContent;
  const sections = getDocumentSections();
  const titlePage = writingMode === "script" ? getScreenplayTitlePage() : null;
  const hasKhmer = [
    title,
    ...sections.flatMap(section => [section.title, section.content]),
    titlePage?.title || "",
    titlePage?.author || "",
    titlePage?.date || ""
  ].some(text => /[\u1780-\u17FF]/.test(text));
  const language = hasKhmer ? "km-KH" : "en-US";
  const paragraphs = [];

  if (titlePage) {
    paragraphs.push(wordParagraph(titlePage.title || title, "Title", language));
    if (titlePage.author) paragraphs.push(wordParagraph(`Written by: ${titlePage.author}`, "Subtitle", language));
    if (titlePage.date) paragraphs.push(wordParagraph(titlePage.date, "", language));
    paragraphs.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
  } else {
    paragraphs.push(wordParagraph(title, "Title", language));
  }

  sections.forEach(section => {
    paragraphs.push(wordParagraph(section.title, "Heading1", language));
    paragraphs.push(wordTextParagraphs(section.content, language));
  });

  const fontProperties = '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Noto Sans Khmer" w:cs="Noto Sans Khmer"/>';
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <w:body>${paragraphs.join("")}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body>
    </w:document>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:docDefaults><w:rPrDefault><w:rPr>${fontProperties}<w:lang w:val="${language}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr/></w:pPrDefault></w:docDefaults>
      <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:rPr>${fontProperties}<w:lang w:val="${language}"/></w:rPr></w:style>
      <w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:rPr><w:b/><w:sz w:val="40"/>${fontProperties}</w:rPr></w:style>
      <w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:rPr>${fontProperties}</w:rPr></w:style>
      <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/>${fontProperties}</w:rPr></w:style>
    </w:styles>`;

  return createStoredZip([
    {
      name: "[Content_Types].xml",
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`
    },
    {
      name: "_rels/.rels",
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`
    },
    {
      name: "word/document.xml",
      content: documentXml
    },
    {
      name: "word/styles.xml",
      content: stylesXml
    },
    {
      name: "word/_rels/document.xml.rels",
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`
    }
  ]);
}

async function exportDocument(format) {
  const title = document.getElementById("manuscriptTitle").textContent;
  const sections = getDocumentSections();
  const titlePage = writingMode === "script" ? getScreenplayTitlePage() : null;
  const titlePageText = titlePage
    ? format === "md"
      ? `## Title Page\n\nTitle: ${titlePage.title}\n\nWritten by: ${titlePage.author}\n\nDate: ${titlePage.date}`
      : `TITLE PAGE\n\nTITLE: ${titlePage.title}\n\nWRITTEN BY: ${titlePage.author}\n\nDATE: ${titlePage.date}`
    : "";
  const documentContent = sections.map(section => format === "md"
    ? `## ${section.title}\n\n${section.content}`
    : `${section.title.toUpperCase()}\n\n${section.content}`).join("\n\n");
  const content = format === "md"
    ? `# ${title}\n\n${titlePageText}${titlePageText ? "\n\n" : ""}${documentContent}`
    : `${title}\n\n${titlePageText}${titlePageText ? "\n\n" : ""}${documentContent}`;
  const mimeType = format === "md" ? "text/markdown;charset=utf-8" : "text/plain;charset=utf-8";
  const blob = new Blob(["\uFEFF", content], { type: mimeType });
  const saveResult = await downloadDocumentBlob(blob, format);
  if (saveResult === "cancelled" || saveResult === "fallback") return;
  showToast(`Exported ${format.toUpperCase()} with English and Khmer text support`);
}

async function exportWordDocument() {
  const saveResult = await downloadDocumentBlob(createWordDocument(), "docx");
  if (saveResult === "cancelled" || saveResult === "fallback") return;
  showToast("Exported DOCX with English and Khmer text support");
}

function parseImportedDocument(text) {
  const titlePage = {
    title: text.match(/^(?:TITLE|Title):\s*(.*)$/im)?.[1]?.trim() || "",
    author: text.match(/^(?:WRITTEN BY|Written by):\s*(.*)$/im)?.[1]?.trim() || "",
    date: text.match(/^DATE:\s*(.*)$/im)?.[1]?.trim() || ""
  };
  const markdownPattern = /^##\s+(Act|Chapter)\s+(.+?)\s*$/gim;
  const plainTextPattern = /^(ACT|CHAPTER)\s+([A-Z0-9]+)\s*$/gim;
  const markers = [...text.matchAll(markdownPattern)].map(match => ({
    index: match.index,
    end: match.index + match[0].length,
    title: `${match[1]} ${match[2].trim()}`,
    mode: match[1].toLowerCase() === "act" ? "script" : "story"
  }));
  if (!markers.length) {
    markers.push(...[...text.matchAll(plainTextPattern)].map(match => ({
      index: match.index,
      end: match.index + match[0].length,
      title: `${match[1][0]}${match[1].slice(1).toLowerCase()} ${match[2]}`,
      mode: match[1].toLowerCase() === "act" ? "script" : "story"
    })));
  }

  if (!markers.length) return null;
  const mode = markers[0].mode;
  const sections = markers.map((marker, index) => ({
    title: marker.title,
    content: text.slice(marker.end, markers[index + 1]?.index ?? text.length).replace(/^\r?\n/, "").trimEnd()
  }));
  return { mode, sections, titlePage };
}

function createSectionButton(index, title) {
  const button = document.createElement("button");
  button.className = `chapter${index === activeSection ? " active" : ""}`;
  button.dataset.chapter = index;
  const number = document.createElement("span");
  number.textContent = String(index).padStart(2, "0");
  const label = document.createElement("div");
  const strong = document.createElement("strong");
  strong.textContent = title;
  const status = document.createElement("small");
  status.textContent = "Draft";
  label.append(strong, status);
  button.append(number, label);
  return button;
}

function applyImportedDocument(text) {
  const parsed = parseImportedDocument(text);
  if (!parsed) {
    sectionDrafts.set(`${writingMode}:${activeSection}`, text);
    document.getElementById("writingArea").value = text;
    updateWordCount();
    showToast(`Imported into ${writingMode === "script" ? "the current act" : "the current chapter"}`);
    return;
  }

  sectionDrafts.clear();
  sectionTitles.clear();
  clearSectionImages();
  writingMode = parsed.mode;
  chapterCount = parsed.sections.length;
  activeSection = 1;
  const chapterList = document.getElementById("chapterList");
  chapterList.replaceChildren();
  parsed.sections.forEach((section, index) => {
    const number = index + 1;
    sectionTitles.set(`${writingMode}:${number}`, section.title);
    sectionDrafts.set(`${writingMode}:${number}`, section.content);
    chapterList.appendChild(createSectionButton(number, section.title));
  });

  document.querySelector(".writer-shell").classList.toggle("script-mode", writingMode === "script");
  document.getElementById("storyToolbar").hidden = writingMode === "script";
  document.getElementById("screenplayToolbar").hidden = writingMode !== "script";
  document.getElementById("screenplayTitlePage").hidden = writingMode !== "script";
  document.getElementById("publishFromWriterButton").hidden = writingMode === "script";
  document.getElementById("manuscriptTitle").textContent = writingMode === "script" ? "Untitled Movie Script" : "Untitled Novel";
  updateWriterToolVisibility();
  if (writingMode === "script") loadMoviePlanner();
  if (writingMode === "script") {
    document.getElementById("screenplayTitle").value = parsed.titlePage.title;
    document.getElementById("screenplayAuthor").value = parsed.titlePage.author;
    document.getElementById("screenplayDate").value = /^\d{4}-\d{2}-\d{2}$/.test(parsed.titlePage.date) ? parsed.titlePage.date : "";
  }
  document.querySelector("#addChapter").innerHTML = `<i data-lucide="plus"></i> Add ${writingMode === "script" ? "act" : "chapter"}`;
  document.getElementById("chapterTitleInput").value = parsed.sections[0].title;
  document.getElementById("writingArea").value = parsed.sections[0].content;
  renderSectionImages();
  updateWordCount();
  window.lucide?.createIcons?.();
  showToast(`Imported ${parsed.sections.length} ${writingMode === "script" ? "acts" : "chapters"}`);
  translatePage(currentLanguage);
}

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function screenplayContentMarkup(content) {
  const lines = String(content).split(/\r?\n/);
  const output = [];
  for (let index = 0; index < lines.length; index += 1) {
    const characterColumns = lines[index].split(/\s{20,}/);
    const dialogueColumns = lines[index + 1]?.split(/\s{20,}/);
    if (characterColumns.length === 2 && dialogueColumns?.length === 2) {
      output.push(`<div class="dual-dialogue"><div>${escapeHtml(characterColumns[0].trim())}<br>${escapeHtml(dialogueColumns[0].trim())}</div><div>${escapeHtml(characterColumns[1].trim())}<br>${escapeHtml(dialogueColumns[1].trim())}</div></div>`);
      index += 1;
    } else {
      output.push(`<div class="screenplay-line">${escapeHtml(lines[index])}</div>`);
    }
  }
  return output.join("");
}

function printDocument() {
  const printWindow = window.open("", "_blank");
  if (!printWindow) {
    showToast("Allow pop-ups to print or save your document as PDF");
    return;
  }

  const title = document.getElementById("manuscriptTitle").textContent;
  const sections = getDocumentSections();
  const titlePage = writingMode === "script" ? getScreenplayTitlePage() : null;
  const hasKhmer = [
    title,
    ...sections.flatMap(section => [section.title, section.content]),
    titlePage?.title || "",
    titlePage?.author || ""
  ].some(text => /[\u1780-\u17FF]/.test(text));
  const documentLanguage = hasKhmer ? "km" : "en";
  const titlePageMarkup = titlePage ? `
    <section class="title-page">
      <div>
        <h1>${escapeHtml(titlePage.title || title)}</h1>
        ${titlePage.author ? `<p>Written by<br>${escapeHtml(titlePage.author)}</p>` : ""}
        ${titlePage.date ? `<p>${escapeHtml(titlePage.date)}</p>` : ""}
      </div>
    </section>
  ` : "";
  const printableSections = sections.map(section => `
    <section>
      <h2>${escapeHtml(section.title)}</h2>
      ${writingMode === "script" ? screenplayContentMarkup(section.content) : `<pre>${escapeHtml(section.content)}</pre>`}
    </section>
  `).join("");
  printWindow.onload = () => {
    const fontSet = printWindow.document.fonts;
    const fontsReady = fontSet
      ? Promise.all([
        fontSet.ready,
        ...(hasKhmer ? [
          fontSet.load('12pt "Noto Sans Khmer"', "ខ្មែរ"),
          fontSet.load('12pt "Battambang"', "ខ្មែរ")
        ] : [])
      ])
      : Promise.resolve();
    fontsReady.then(
      () => printWindow.print(),
      error => {
        console.error("Could not load the print font.", error);
        showToast("Could not load the document font. Printing with installed fonts instead.");
        printWindow.print();
      }
    );
  };
  printWindow.document.open();
  printWindow.document.write(`<!doctype html>
    <html lang="${documentLanguage}">
      <head>
        <meta charset="utf-8">
        <title>${escapeHtml(title)}</title>
        <link href="https://fonts.googleapis.com/css2?family=Battambang:wght@400;700&family=Courier+Prime:wght@400;700&family=Hanuman:wght@400;700&family=Noto+Sans+Khmer:wght@400;600;700&display=swap" rel="stylesheet">
        <style>
          body { max-width: 760px; margin: 40px auto; padding: 0 32px; color: #17241f; font: 12pt/1.8 "Courier Prime", "Courier New", "Battambang", "Noto Sans Khmer", monospace; }
          h1, h2 { font-family: "Battambang", "Noto Sans Khmer", "Khmer OS System", "Leelawadee UI", sans-serif; }
          h1 { margin-bottom: 36px; font-size: 24pt; }
          section { margin: 0 0 32px; break-inside: auto; }
          .title-page { min-height: 9in; display: grid; place-items: center; text-align: center; break-after: page; page-break-after: always; }
          .title-page h1 { font-size: 24pt; }
          .title-page p { margin-top: 40px; }
          h2 { font-size: 16pt; }
          pre, .screenplay-line { white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; line-height: 1.8; }
          .dual-dialogue { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; break-inside: avoid; page-break-inside: avoid; }
          .dual-dialogue > div { min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.8; }
          @media print { body { max-width: none; margin: 0; padding: 0; font-family: "Courier Prime", "Courier New", "Battambang", "Noto Sans Khmer", monospace; } .dual-dialogue { break-inside: avoid; page-break-inside: avoid; } }
        </style>
      </head>
      <body>${titlePageMarkup}${titlePage ? "" : `<h1>${escapeHtml(title)}</h1>`}${printableSections}</body>
    </html>`);
  printWindow.document.close();
}

function importDocumentFile(file) {
  const reader = new FileReader();
  reader.onload = () => {
    if (typeof reader.result !== "string") {
      showToast("Could not read that document as text");
      return;
    }
    const imported = reader.result.replace(/^\uFEFF/, "");
    if (!window.confirm(translateUiText("Importing replaces the current section, or replaces all sections when the file contains Act or Chapter headings. Continue?"))) return;
    applyImportedDocument(imported);
  };
  reader.onerror = () => showToast("Could not read that document");
  reader.readAsText(file, "UTF-8");
}

function addWritingSection() {
  saveActiveSection();
  chapterCount += 1;
  activeSection = chapterCount;
  const chapter = document.createElement("button");
  chapter.className = "chapter active";
  chapter.dataset.chapter = chapterCount;
  chapter.innerHTML = `<span>${String(chapterCount).padStart(2, "0")}</span><div><strong>${sectionTitle(chapterCount)}</strong><small>Blank</small></div>`;
  document.querySelectorAll(".chapter").forEach(item => item.classList.remove("active"));
  document.getElementById("chapterList").appendChild(chapter);
  document.getElementById("chapterTitleInput").value = sectionTitle(chapterCount);
  document.getElementById("writingArea").value = "";
  renderSectionImages();
  updateWordCount();
  document.getElementById("writingArea").focus();
  translatePage(currentLanguage);
}

function insertScreenplayBlock(type) {
  const area = document.getElementById("writingArea");
  const blocks = {
    scene: { before: "\n\n", text: "INT. LOCATION - DAY", after: "\n" },
    action: { before: "\n\n", text: "[Action description]", after: "\n" },
    character: { before: "\n\n                    ", text: "CHARACTER NAME", after: "\n" },
    parenthetical: { before: "\n                    (", text: "direction", after: ")\n" },
    dialogue: { before: "\n                    ", text: "[Dialogue]", after: "\n" },
    transition: { before: "\n\n                                      ", text: "CUT TO:", after: "\n\n" },
    shot: { before: "\n\n", text: "SHOT: [Describe the shot]", after: "\n" },
    lyrics: { before: "\n\n                    ", text: "[LYRICS: Add song lyrics]", after: "\n" },
    image: { before: "\n\n", text: "[IMAGE: Describe the image or visual]", after: "\n" },
    sequence: { before: "\n\n", text: "SEQUENCE: [Describe the sequence]\n1. [First beat]\n2. [Second beat]\n3. [Third beat]", after: "\n" },
    "dual-dialogue": { before: "\n\n", text: "CHARACTER ONE                     CHARACTER TWO\n[Dialogue line]                       [Dialogue line]", after: "\n" },
    outline: { before: "\n\n", text: "OUTLINE\n- [Story beat]\n- [Story beat]\n- [Story beat]", after: "\n" },
    "end-act": { before: "\n\n                     ", text: "END OF ACT", after: "\n\n" }
  };
  const block = blocks[type];
  if (!block) return;
  const start = area.selectionStart;
  const end = area.selectionEnd;
  const insertion = `${block.before}${block.text}${block.after}`;
  area.setRangeText(insertion, start, end, "end");
  const selectionStart = start + block.before.length;
  area.setSelectionRange(selectionStart, selectionStart + block.text.length);
  area.focus();
  updateWordCount();
}

function khmerCharacter(value) {
  return /[\u1780-\u17FF]/.test(value);
}

function isSceneHeadingLine(line) {
  return /^(?:INT\.?|EXT\.?|INT\/EXT\.?|I\/E\.?|ឈុត|ក្នុង|ក្រៅ|ក្នុង\/ក្រៅ|ក្រៅ\/ក្នុង|ក្នុងឈុត|ក្រៅឈុត)/i.test(line.trim());
}

function formatSceneHeadingLine(line) {
  const trimmed = line.trim();
  return khmerCharacter(trimmed) ? trimmed : trimmed.toUpperCase();
}

function currentLineInfo(area) {
  const start = area.value.lastIndexOf("\n", area.selectionStart - 1) + 1;
  const endIndex = area.value.indexOf("\n", area.selectionStart);
  const end = endIndex === -1 ? area.value.length : endIndex;
  return { start, end, text: area.value.slice(start, end) };
}

function replaceCurrentLine(area, text) {
  const line = currentLineInfo(area);
  area.setRangeText(text, line.start, line.end, "end");
}

function knownCharacterNames(text) {
  const names = new Set();
  text.split(/\r?\n/).forEach(line => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.length > 32 || isSceneHeadingLine(trimmed)) return;
    if (/^[A-Z][A-Z0-9 .'()-]{1,31}$/.test(trimmed) && !/(?:CUT TO|FADE IN|FADE OUT|END OF ACT|SHOT:|SEQUENCE:|OUTLINE)/.test(trimmed)) {
      names.add(trimmed);
    } else if (/[\u1780-\u17FF]/.test(trimmed) && !/[.!?,:;]/.test(trimmed) && trimmed.length >= 2) {
      names.add(trimmed);
    }
  });
  return [...names];
}

function characterSuggestions(area) {
  const line = currentLineInfo(area).text.trim();
  if (line.length < 2) return [];
  const prefix = line.toLowerCase();
  return knownCharacterNames(area.value)
    .filter(name => name.toLowerCase().startsWith(prefix) && name.toLowerCase() !== prefix)
    .slice(0, 6);
}

function showCharacterSuggestions(area) {
  const popup = document.getElementById("characterAutocomplete");
  if (!popup || writingMode !== "script") return;
  const suggestions = characterSuggestions(area);
  popup.replaceChildren();
  if (!suggestions.length) {
    popup.hidden = true;
    return;
  }
  suggestions.forEach((name, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = name;
    button.classList.toggle("active", index === 0);
    button.addEventListener("mousedown", event => {
      event.preventDefault();
      replaceCurrentLine(area, name);
      popup.hidden = true;
      area.focus();
    });
    popup.appendChild(button);
  });
  const rect = area.getBoundingClientRect();
  popup.style.left = `${Math.max(8, rect.left + 20)}px`;
  popup.style.top = `${Math.min(window.innerHeight - 180, rect.bottom - 80)}px`;
  popup.hidden = false;
}

function acceptCharacterSuggestion(area) {
  const popup = document.getElementById("characterAutocomplete");
  const selected = popup?.querySelector("button.active");
  if (!selected || popup.hidden) return false;
  replaceCurrentLine(area, selected.textContent);
  popup.hidden = true;
  area.focus();
  return true;
}

function handleScriptKeydown(event) {
  if (writingMode !== "script" || event.isComposing) return;
  const area = document.getElementById("writingArea");
  const key = event.key.toLowerCase();
  const shortcutMap = {
    "1": "scene",
    "2": "action",
    "3": "character",
    "4": "parenthetical",
    "5": "dialogue",
    "6": "transition"
  };
  if (event.ctrlKey && !event.altKey && shortcutMap[event.key] && !event.shiftKey) {
    event.preventDefault();
    insertScreenplayBlock(shortcutMap[event.key]);
    return;
  }
  if (event.ctrlKey && event.shiftKey && key === "d") {
    event.preventDefault();
    insertScreenplayBlock("dual-dialogue");
    return;
  }
  if ((event.key === "Enter" || event.key === "Tab") && acceptCharacterSuggestion(area)) {
    event.preventDefault();
    return;
  }
  if (event.key === "Enter") {
    const line = currentLineInfo(area).text;
    if (isSceneHeadingLine(line)) {
      replaceCurrentLine(area, formatSceneHeadingLine(line));
    } else if (/^[A-Za-z][A-Za-z0-9 .'()-]{1,31}$/.test(line.trim()) && !isSceneHeadingLine(line)) {
      const name = line.trim();
      const indentedCharacter = /^ {20,}[A-Za-z][A-Za-z0-9 .'()-]{1,31}$/.test(line);
      const known = knownCharacterNames(area.value).some(item => item.toLowerCase() === name.toLowerCase());
      if (indentedCharacter || known) replaceCurrentLine(area, name.toUpperCase());
    }
    return;
  }
  if (event.key === "Tab") {
    event.preventDefault();
    area.setRangeText("    ", area.selectionStart, area.selectionEnd, "end");
    area.focus();
  }
}

function getAccounts() {
  try {
    return JSON.parse(localStorage.getItem("dreamoraAccounts") || "[]");
  } catch {
    return [];
  }
}

function getCurrentAccount() {
  try {
    return JSON.parse(localStorage.getItem("dreamoraSession") || "null");
  } catch {
    return null;
  }
}

function isSiteOwner() {
  const account = getCurrentAccount();
  if (!account?.email) return false;
  const ownerEmail = localStorage.getItem("dreamoraOwnerEmail");
  return Boolean(ownerEmail && account.email.toLowerCase() === ownerEmail.toLowerCase());
}

function updateTextEditingControl() {
  const button = document.getElementById("editTextButton");
  if (!button) return;
  const allowed = isSiteOwner();
  button.hidden = !allowed;
  if (!allowed) {
    document.body.classList.remove("site-editing");
    button.classList.remove("active");
    button.setAttribute("aria-pressed", "false");
    button.innerHTML = '<i data-lucide="pencil"></i><span>Edit text</span>';
    document.querySelectorAll(editableTextSelector).forEach(element => {
      if (!element.closest(".auth-overlay")) element.contentEditable = "false";
    });
  }
  window.lucide?.createIcons?.();
  translatePage(currentLanguage);
}

function getProfileData(account) {
  if (!account) return {};
  const saved = getAccounts().find(item => item.email === account.email);
  const profile = saved ? { ...account, ...saved } : { ...account };
  delete profile.password;
  delete profile.passwordHash;
  delete profile.passwordSalt;
  delete profile.passwordVersion;
  return profile;
}

function canChangeProfileItem(lastChangedAt) {
  const timestamp = Number(lastChangedAt);
  return !Number.isFinite(timestamp) || Date.now() - timestamp >= profileChangeInterval;
}

function renderProfileAvatar(name, photo) {
  const avatar = document.getElementById("profileAvatar");
  if (photo) {
    const image = document.createElement("img");
    image.src = photo;
    image.alt = "";
    avatar.replaceChildren(image);
    return;
  }
  avatar.textContent = (name || "M").trim().charAt(0).toUpperCase();
}

function renderProfileButton(account) {
  const profile = document.getElementById("profileButton");
  profile.replaceChildren();
  if (account?.profilePhoto) {
    const image = document.createElement("img");
    image.src = account.profilePhoto;
    image.alt = "";
    profile.append(image);
  } else {
    profile.textContent = account?.name?.trim().charAt(0).toUpperCase() || "M";
  }
  profile.setAttribute("aria-label", account?.email ? `${account.name} account` : "Sign in or create an account");
}

function prepareProfilePhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject("Could not read the selected image.");
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject("This image could not be opened.");
      image.onload = () => {
        const scale = Math.min(1, 512 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext("2d");
        if (!context) {
          reject("This image could not be processed.");
          return;
        }
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function updateProfileChangeControls(account) {
  const nameInput = document.getElementById("profileName");
  const photoInput = document.getElementById("profilePhotoInput");
  nameInput.disabled = !account?.email || !canChangeProfileItem(account.nameChangedAt);
  photoInput.disabled = !account?.email || !canChangeProfileItem(account.profilePhotoChangedAt);
}

function openProfile() {
  const account = getProfileData(getCurrentAccount());
  showView("profile");
  pendingProfilePhoto = null;
  document.getElementById("profilePhotoInput").value = "";

  const loggedIn = Boolean(account?.email);
  document.getElementById("profileName").value = account.name || "";
  document.getElementById("profileEmail").value = account.email || "";
  document.getElementById("profilePhone").value = account.phone || "";
  document.getElementById("profileBio").value = account.bio || "";
  document.getElementById("profileLanguage").value = account.language || localStorage.getItem("dreamoraLanguage") || "en";
  document.getElementById("profileInstagram").value = account.instagram || "";
  document.getElementById("profileTiktok").value = account.tiktok || "";
  document.getElementById("profileFacebook").value = account.facebook || "";
  renderProfileAvatar(account.name, account.profilePhoto);
  document.getElementById("profileLogoutButton").hidden = !loggedIn;
  document.getElementById("profileLoginButton").hidden = loggedIn;
  document.querySelectorAll("#profilePhone, #profileBio, #profileLanguage, #profileInstagram, #profileTiktok, #profileFacebook").forEach(field => {
    field.disabled = false;
  });
  updateProfileChangeControls(account);
  renderSavedBooks();
  renderProfileConnections(activeConnectionList);
}

function closeProfile() {
  showView("store");
}

const uiTranslations = {
  "Edit text": "កែសម្រួលអត្ថបទ",
  "Done": "រួចរាល់",
  "Search": "ស្វែងរក",
  "Like": "ចូលចិត្ត",
  "Liked": "បានចូលចិត្ត",
  "Comment": "មតិយោបល់",
  "Comments": "មតិយោបល់",
  "Follow": "តាមដាន",
  "Followers": "អ្នកតាមដាន",
  "Friends": "មិត្តភក្តិ",
  "Friend": "មិត្ត",
  "Following": "កំពុងតាមដាន",
  "Notifications": "ការជូនដំណឹង",
  "Mark all as read": "សម្គាល់ទាំងអស់ថាបានអាន",
  "No notifications yet.": "មិនទាន់មានការជូនដំណឹងទេ។",
  "No followers yet.": "មិនទាន់មានអ្នកតាមដានទេ។",
  "Not following anyone yet.": "អ្នកមិនទាន់តាមដាននរណាម្នាក់ទេ។",
  "No friends yet.": "មិនទាន់មានមិត្តភក្តិទេ។",
  "Your community": "សហគមន៍របស់អ្នក",
  "Friends & Followers": "មិត្តភក្តិ និងអ្នកតាមដាន",
  "Your activity": "សកម្មភាពរបស់អ្នក",
  "Reply": "ឆ្លើយតប",
  "Write a reply...": "សរសេរការឆ្លើយតប...",
  "Could not save your following list": "មិនអាចរក្សាទុកបញ្ជីអ្នកដែលអ្នកតាមដានបានទេ",
  "Could not save notifications": "មិនអាចរក្សាទុកការជូនដំណឹងបានទេ",
  "The comment you are replying to could not be found.": "រកមិនឃើញមតិយោបល់ដែលអ្នកចង់ឆ្លើយតបទេ។",
  "Save for later": "រក្សាទុកអានពេលក្រោយ",
  "Saved for later": "បានរក្សាទុកសម្រាប់ពេលក្រោយ",
  "Your reading list": "បញ្ជីអានរបស់អ្នក",
  "Remove from saved": "ដកចេញពីបញ្ជីដែលបានរក្សាទុក",
  "No books saved yet. Save a novel from Read Books to find it here.": "មិនទាន់មានសៀវភៅដែលបានរក្សាទុកទេ។ រក្សាទុកប្រលោមលោកពីផ្នែកអានសៀវភៅ ដើម្បីរកវានៅទីនេះ។",
  "No comments yet. Start the conversation.": "មិនទាន់មានមតិយោបល់ទេ។ ចាប់ផ្តើមការសន្ទនា។",
  "Write a comment...": "សរសេរមតិយោបល់...",
  "Post comment": "បង្ហោះមតិយោបល់",
  "Reader": "អ្នកអាន",
  "Removed from saved books": "បានដកចេញពីបញ្ជីសៀវភៅដែលបានរក្សាទុក",
  "Could not save this change": "មិនអាចរក្សាទុកការផ្លាស់ប្តូរនេះបានទេ",
  "Could not save your reading list": "មិនអាចរក្សាទុកបញ្ជីអានរបស់អ្នកបានទេ",
  "Add photo": "បន្ថែមរូបថត",
  "Chapter photos": "រូបថតក្នុងជំពូក",
  "Search books": "ស្វែងរកសៀវភៅ",
  "Search by title or author": "ស្វែងរកតាមចំណងជើង ឬអ្នកនិពន្ធ",
  "Book categories": "ប្រភេទសៀវភៅ",
  "Close": "បិទ",
  "Close profile": "បិទប្រវត្តិរូប",
  "Close search": "បិទការស្វែងរក",
  "Write a story or novel": "សរសេររឿង ឬប្រលោមលោក",
  "Write a movie script": "សរសេរអត្ថបទភាពយន្ត",
  "Story Notes": "កំណត់ចំណាំរឿង",
  "Writer tools": "ឧបករណ៍អ្នកនិពន្ធ",
  "Movie planner sections": "ផ្នែកអ្នករៀបចំភាពយន្ត",
  "Movie Planner": "ផែនការភាពយន្ត",
  "Brainstorm": "បំផុសគំនិត",
  "Movie Prompt": "ប្រអប់បញ្ជាភាពយន្ត",
  "Structure": "រចនាសម្ព័ន្ធ",
  "Story Draft": "សេចក្តីព្រាងរឿង",
  "Draft a story from your prompt, notes, and selected structure. Review it before adding it to your screenplay.": "បង្កើតសេចក្តីព្រាងរឿងពីប្រអប់បញ្ជា កំណត់ចំណាំ និងរចនាសម្ព័ន្ធដែលបានជ្រើស។ ពិនិត្យមុនបញ្ចូលទៅក្នុងអត្ថបទភាពយន្ត។",
  "Generate story draft": "បង្កើតសេចក្តីព្រាងរឿង",
  "Story draft": "សេចក្តីព្រាងរឿង",
  "Your story draft will appear here...": "សេចក្តីព្រាងរឿងរបស់អ្នកនឹងបង្ហាញនៅទីនេះ...",
  "Insert into screenplay": "បញ្ចូលទៅក្នុងអត្ថបទភាពយន្ត",
  "Add your movie idea or prompt before generating a draft.": "បន្ថែមគំនិតភាពយន្ត ឬប្រអប់បញ្ជាមុនពេលបង្កើតសេចក្តីព្រាង។",
  "Generating story draft with Gemini...": "កំពុងបង្កើតសេចក្តីព្រាងរឿងដោយ Gemini...",
  "Story draft generated. Review it before adding it to the screenplay.": "បានបង្កើតសេចក្តីព្រាងរឿង។ សូមពិនិត្យមុនបញ្ចូលទៅក្នុងអត្ថបទភាពយន្ត។",
  "Story draft added to the current act.": "បានបញ្ចូលសេចក្តីព្រាងរឿងទៅក្នុងឈុតបច្ចុប្បន្ន។",
  "Could not reach the story service. Start the local server and open http://127.0.0.1:8000.": "មិនអាចភ្ជាប់ទៅសេវាសរសេររឿងបានទេ។ ចាប់ផ្ដើមម៉ាស៊ីនមេក្នុងតំបន់ ហើយបើក http://127.0.0.1:8000។",
  "The story service returned an invalid response.": "សេវាសរសេររឿងបានត្រឡប់មកវិញនូវការឆ្លើយតបមិនត្រឹមត្រូវ។",
  "Gemini could not generate a story. Check your API key and quota.": "Gemini មិនអាចបង្កើតរឿងបានទេ។ សូមពិនិត្យ API key និងកូតារបស់អ្នក។",
  "Gemini API key is missing. Set GEMINI_API_KEY before starting the server.": "បាត់ Gemini API key។ កំណត់ GEMINI_API_KEY មុនពេលចាប់ផ្ដើមម៉ាស៊ីនមេ។",
  "Gemini API key is invalid or does not have access.": "Gemini API key មិនត្រឹមត្រូវ ឬគ្មានសិទ្ធិចូលប្រើទេ។",
  "Gemini quota reached. Check your Google AI Studio usage limits.": "បានដល់កូតា Gemini។ សូមពិនិត្យកម្រិតប្រើប្រាស់ Google AI Studio។",
  "Brainstorm your film, draft a prompt, or plan its structure.": "បំផុសគំនិត សរសេរសំណើ និងរៀបចំរចនាសម្ព័ន្ធភាពយន្តរបស់អ្នក។",
  "Ideas and story beats": "គំនិត និងចំណុចសំខាន់ៗនៃរឿង",
  "Characters, scenes, twists, and ideas...": "តួអង្គ ឈុត ការប្រែប្រួលសាច់រឿង និងគំនិត...",
  "Movie prompt": "សេចក្តីណែនាំសម្រាប់ភាពយន្ត",
  "Describe the movie you want to write...": "ពិពណ៌នាអំពីភាពយន្តដែលអ្នកចង់សរសេរ...",
  "Story structure": "រចនាសម្ព័ន្ធសាច់រឿង",
  "Three-act structure": "រចនាសម្ព័ន្ធបីឈុត",
  "Five-act structure": "រចនាសម្ព័ន្ធប្រាំឈុត",
  "Setup, confrontation, and resolution.": "ការចាប់ផ្តើម ជម្លោះ និងការបញ្ចប់។",
  "Setup, rising action, turning point, crisis, and resolution.": "ការចាប់ផ្តើម ការកើនឡើងនៃសកម្មភាព ចំណុចប្រែប្រួល វិបត្តិ និងការបញ្ចប់។",
  "Insert structure into script": "បញ្ចូលរចនាសម្ព័ន្ធទៅក្នុងអត្ថបទភាពយន្ត",
  "Structure inserted into script": "បានបញ្ចូលរចនាសម្ព័ន្ធទៅក្នុងអត្ថបទភាពយន្ត",
  "Could not load movie planner notes": "មិនអាចផ្ទុកកំណត់ចំណាំផែនការភាពយន្តបានទេ",
  "Could not save movie planner notes": "មិនអាចរក្សាទុកកំណត់ចំណាំផែនការភាពយន្តបានទេ",
  "ACT I — SETUP": "ឈុតទី១ — ការចាប់ផ្តើម",
  "ACT II — CONFRONTATION": "ឈុតទី២ — ជម្លោះ",
  "ACT III — RESOLUTION": "ឈុតទី៣ — ការបញ្ចប់",
  "ACT II — RISING ACTION": "ឈុតទី២ — ការកើនឡើងនៃសកម្មភាព",
  "ACT III — TURNING POINT": "ឈុតទី៣ — ចំណុចប្រែប្រួល",
  "ACT IV — CRISIS": "ឈុតទី៤ — វិបត្តិ",
  "ACT V — RESOLUTION": "ឈុតទី៥ — ការបញ្ចប់",
  "Opening image": "រូបភាពបើកឆាក",
  "Introduce the protagonist and their goal": "ណែនាំតួឯក និងគោលដៅរបស់ពួកគេ",
  "Inciting incident": "ព្រឹត្តិការណ៍ចាប់ផ្តើម",
  "Decision that starts the journey": "ការសម្រេចចិត្តដែលចាប់ផ្តើមដំណើរ",
  "Escalating obstacles": "ឧបសគ្គកាន់តែកើនឡើង",
  "Midpoint revelation": "ការបង្ហាញការពិតនៅចំណុចកណ្តាល",
  "Stakes rise": "ហានិភ័យកាន់តែខ្ពស់",
  "Lowest point": "ចំណុចទាបបំផុត",
  "Final confrontation": "ជម្លោះចុងក្រោយ",
  "Climax": "ចំណុចកំពូល",
  "Resolution": "ការបញ្ចប់",
  "Introduce the world and protagonist": "ណែនាំពិភពរឿង និងតួឯក",
  "First major obstacle": "ឧបសគ្គធំដំបូង",
  "Stakes reach their peak": "ហានិភ័យឈានដល់កម្រិតខ្ពស់បំផុត",
  "Read books": "អានសៀវភៅ",
  "Publish a novel": "បោះពុម្ពប្រលោមលោក",
  "Editor's selection": "ជម្រើសរបស់អ្នកកែសម្រួល",
  "Stories that stay": "រឿងដែលនៅជាប់ក្នុងចិត្ត",
  "with you.": "របស់អ្នក",
  "A handpicked collection of unforgettable novels for slow evenings and curious minds.": "សៀវភៅប្រលោមលោកដែលបានជ្រើសរើសយ៉ាងពិសេស សម្រាប់ពេលល្ងាចដ៏ស្ងប់ស្ងាត់ និងអ្នកដែលចង់ស្វែងយល់",
  "Explore this week's picks": "ស្វែងយល់ពីសៀវភៅពិសេសប្រចាំសប្តាហ៍",
  "Curated for you": "ជ្រើសរើសសម្រាប់អ្នក",
  "Popular this week": "ពេញនិយមប្រចាំសប្តាហ៍",
  "All": "ទាំងអស់",
  "Fiction": "ប្រលោមលោក",
  "Romance": "ស្នេហា",
  "Mystery": "អាថ៌កំបាំង",
  "Continue reading": "អានបន្ត",
  "Your shelf": "ធ្នើសៀវភៅរបស់អ្នក",
  "Because you liked mysteries": "ដោយសារអ្នកចូលចិត្តរឿងអាថ៌កំបាំង",
  "Start a new story": "ចាប់ផ្តើមរឿងថ្មី",
  "Turn an idea into a manuscript.": "បម្លែងគំនិតទៅជាស្នាដៃសរសេរ",
  "68% complete": "បានបញ្ចប់ ៦៨%",
  "The Silent Map cover": "គម្របសៀវភៅ The Silent Map",
  "Midnight Library cover": "គម្របសៀវភៅ Midnight Library",
  "No published books yet": "មិនទាន់មានសៀវភៅបោះពុម្ពទេ",
  "Books appear here when a writer publishes a novel.": "សៀវភៅនឹងបង្ហាញនៅទីនេះ នៅពេលអ្នកនិពន្ធបោះពុម្ពប្រលោមលោក",
  "No books found": "រកមិនឃើញសៀវភៅទេ",
  "Create your account": "បង្កើតគណនីរបស់អ្នក",
  "Write stories, discover books, and publish your work.": "សរសេររឿង ស្វែងរកសៀវភៅ និងបោះពុម្ពស្នាដៃរបស់អ្នក",
  "Local demo accounts only—not secure authentication. Do not reuse passwords or store sensitive information here.": "គណនីសាកល្បងក្នុងតំបន់ប៉ុណ្ណោះ—មិនមែនជាការផ្ទៀងផ្ទាត់អត្តសញ្ញាណដែលមានសុវត្ថិភាពទេ។ កុំប្រើពាក្យសម្ងាត់ដដែល ឬរក្សាទុកព័ត៌មានសម្ងាត់នៅទីនេះ។",
  "Account options": "ជម្រើសគណនី",
  "Sign up": "ចុះឈ្មោះ",
  "Log in": "ចូលគណនី",
  "Log out": "ចាកចេញ",
  "Welcome back": "សូមស្វាគមន៍មកវិញ",
  "Log in to continue writing and reading.": "ចូលគណនីដើម្បីបន្តសរសេរ និងអាន",
  "Name": "ឈ្មោះ",
  "Email": "អ៊ីមែល",
  "Password": "ពាក្យសម្ងាត់",
  "Create account": "បង្កើតគណនី",
  "Your name": "ឈ្មោះរបស់អ្នក",
  "At least 12 characters": "យ៉ាងតិច ១២ តួអក្សរ",
  "Secure password storage isn't available in this browser. Use HTTPS or http://127.0.0.1.": "កម្មវិធីរុករកនេះមិនគាំទ្រការរក្សាទុកពាក្យសម្ងាត់ដោយសុវត្ថិភាពទេ។ សូមប្រើ HTTPS ឬ http://127.0.0.1។",
  "Could not save the account. Check available browser storage.": "មិនអាចរក្សាទុកគណនីបានទេ។ សូមពិនិត្យទំហំផ្ទុកក្នុងកម្មវិធីរុករក។",
  "Could not securely update this account. Please try again.": "មិនអាចធ្វើបច្ចុប្បន្នភាពគណនីនេះដោយសុវត្ថិភាពបានទេ។ សូមព្យាយាមម្តងទៀត។",
  "Your password": "ពាក្យសម្ងាត់របស់អ្នក",
  "Screenplay title": "ចំណងជើងអត្ថបទភាពយន្ត",
  "Author name": "ឈ្មោះអ្នកនិពន្ធ",
  "Profile": "ប្រវត្តិរូប",
  "My account": "គណនីរបស់ខ្ញុំ",
  "Profile settings": "ការកំណត់ប្រវត្តិរូប",
  "Profile photo": "រូបថតប្រវត្តិរូប",
  "Profile photo changes are limited to once every 7 days.": "អាចផ្លាស់ប្តូររូបថតប្រវត្តិរូបបានតែម្តងក្នុងរយៈពេល ៧ ថ្ងៃ។",
  "Name changes are limited to once every 7 days.": "អាចផ្លាស់ប្តូរឈ្មោះបានតែម្តងក្នុងរយៈពេល ៧ ថ្ងៃ។",
  "Tell readers about yourself": "ប្រាប់អ្នកអានអំពីខ្លួនអ្នក",
  "Phone number": "លេខទូរសព្ទ",
  "Bio": "ប្រវត្តិរូបសង្ខេប",
  "Language": "ភាសា",
  "Social links": "តំណភ្ជាប់បណ្តាញសង្គម",
  "Save profile": "រក្សាទុកប្រវត្តិរូប",
  "Instagram": "Instagram",
  "TikTok": "TikTok",
  "Facebook": "Facebook",
  "Guest": "ភ្ញៀវ",
  "Not signed in": "មិនទាន់ចូលគណនី",
  "English": "អង់គ្លេស",
  "Khmer": "ខ្មែរ",
  "MANUSCRIPT": "ស្នាដៃសរសេរ",
  "Untitled Novel": "ប្រលោមលោកគ្មានចំណងជើង",
  "Untitled Movie Script": "អត្ថបទភាពយន្តគ្មានចំណងជើង",
  "Chapter One": "ជំពូកទីមួយ",
  "Chapter Two": "ជំពូកទីពីរ",
  "Chapter Three": "ជំពូកទីបី",
  "Draft": "សេចក្តីព្រាង",
  "Blank": "ទទេ",
  "Add chapter": "បន្ថែមជំពូក",
  "Add act": "បន្ថែមឈុត",
  "Library": "បណ្ណាល័យ",
  "Import .txt / .md": "នាំចូល .txt / .md",
  "Export .txt": "នាំចេញ .txt",
  "Export .md": "នាំចេញ .md",
  "Export .docx": "នាំចេញ .docx",
  "Save dialog unavailable. Downloading with browser settings instead.": "មិនអាចបើកផ្ទាំងជ្រើសទីតាំងរក្សាទុកបានទេ។ កំពុងទាញយកដោយប្រើការកំណត់របស់កម្មវិធីរុករក។",
  "Print / Save PDF": "បោះពុម្ព / រក្សាទុកជា PDF",
  "Screenplay formatting": "ទម្រង់អត្ថបទភាពយន្ត",
  "Scene": "ឈុត",
  "Scene Heading": "ឈុត",
  "Action": "សកម្មភាព",
  "Character": "តួអង្គ",
  "Parenthetical": "សេចក្តីណែនាំក្នុងវង់ក្រចក",
  "Dialogue": "សន្ទនា",
  "Transition": "ការផ្លាស់ប្តូរឈុត",
  "Shot": "ទិដ្ឋភាពកាមេរ៉ា",
  "Lyrics": "ទំនុកច្រៀង",
  "Image": "រូបភាព",
  "Sequence": "លំដាប់",
  "Dual Dialogue": "សន្ទនាពីរតួ",
  "Outline": "គ្រោងរឿង",
  "New Act": "ឈុតថ្មី",
  "End Act": "បញ្ចប់ឈុត",
  "Export PDF": "នាំចេញ PDF",
  "Save": "រក្សាទុក",
  "SCREENPLAY TITLE PAGE": "ទំព័រចំណងជើងអត្ថបទភាពយន្ត",
  "Title": "ចំណងជើង",
  "Written by": "និពន្ធដោយ",
  "Date": "កាលបរិច្ឆេទ",
  "Bold": "ដិត",
  "Italic": "ទ្រេត",
  "Heading": "ចំណងជើងរង",
  "Quote": "សម្រង់",
  "Saved": "បានរក្សាទុក",
  "Saving...": "កំពុងរក្សាទុក...",
  "Write your story in English or Khmer": "សរសេររឿងរបស់អ្នកជាភាសាអង់គ្លេស ឬខ្មែរ",
  "Chapter title": "ចំណងជើងជំពូក",
  "Characters, scenes, plot ideas...": "តួអង្គ ឈុត និងគំនិតសាច់រឿង...",
  "words": "ពាក្យ",
  "Personal collection": "បណ្ណសារផ្ទាល់ខ្លួន",
  "My Library": "បណ្ណាល័យរបស់ខ្ញុំ",
  "Write a new book": "សរសេរសៀវភៅថ្មី",
  "Start a manuscript": "ចាប់ផ្តើមសរសេរស្នាដៃ",
  "Chat": "ជជែក",
  "Talk with other writers": "ជជែកជាមួយអ្នកនិពន្ធផ្សេងទៀត",
  "Your chats": "ការជជែករបស់អ្នក",
  "All chats": "ការជជែកទាំងអស់",
  "New chat": "ជជែកថ្មី",
  "Create group": "បង្កើតក្រុម",
  "Start chat": "ចាប់ផ្តើមជជែក",
  "Group name": "ឈ្មោះក្រុម",
  "Choose a chat": "ជ្រើសរើសការជជែក",
  "Start a private chat or create a group with other writers.": "ចាប់ផ្តើមជជែកឯកជន ឬបង្កើតក្រុមជាមួយអ្នកនិពន្ធផ្សេងទៀត។",
  "Write a message...": "សរសេរសារ...",
  "Send": "ផ្ញើ",
  "Log in to use Chat": "ចូលគណនីដើម្បីប្រើការជជែក",
  "Use your Dreamora account. Chats are saved only in this browser.": "ប្រើគណនី Dreamora របស់អ្នក។ ការជជែកត្រូវបានរក្សាទុកតែក្នុងកម្មវិធីរុករកនេះប៉ុណ្ណោះ។",
  "Chat is saved only in this browser and will not sync to other devices.": "ការជជែកត្រូវបានរក្សាទុកតែក្នុងកម្មវិធីរុករកនេះ ហើយមិនធ្វើសមកាលកម្មទៅឧបករណ៍ផ្សេងទេ។",
  "Create an account": "បង្កើតគណនី",
  "Switch account": "ប្តូរគណនី",
  "Friend's Dreamora name or email": "ឈ្មោះ ឬអ៊ីមែល Dreamora របស់មិត្ត",
  "They need a Dreamora account saved in this browser.": "ពួកគេត្រូវមានគណនី Dreamora ក្នុងកម្មវិធីរុករកនេះ។",
  "Members' Dreamora names or emails": "ឈ្មោះ ឬអ៊ីមែល Dreamora របស់សមាជិក",
  "Add names or emails separated by commas": "បញ្ចូលឈ្មោះ ឬអ៊ីមែលដោយបំបែកដោយសញ្ញាក្បៀស",
  "Members need Dreamora accounts saved in this browser.": "សមាជិកត្រូវមានគណនី Dreamora ក្នុងកម្មវិធីរុករកនេះ។",
  "Enter an account name or email.": "បញ្ចូលឈ្មោះគណនី ឬអ៊ីមែល។",
  "Enter a group name.": "បញ្ចូលឈ្មោះក្រុម។",
  "Several accounts use this name. Enter the email instead.": "មានគណនីច្រើនប្រើឈ្មោះនេះ។ សូមបញ្ចូលអ៊ីមែលជំនួស។",
  "You cannot start a chat with yourself.": "អ្នកមិនអាចចាប់ផ្តើមជជែកជាមួយខ្លួនឯងបានទេ។",
  "Add at least one other account to the group.": "បន្ថែមគណនីមួយទៀតយ៉ាងតិចទៅក្រុម។",
  "Could not read local chat data.": "មិនអាចអានទិន្នន័យការជជែកក្នុងកម្មវិធីរុករកបានទេ។",
  "Could not save local chats. Check browser storage.": "មិនអាចរក្សាទុកការជជែកក្នុងកម្មវិធីរុករកបានទេ។ សូមពិនិត្យកន្លែងផ្ទុកទិន្នន័យ។",
  "Could not load chats for this account.": "មិនអាចផ្ទុកការជជែកសម្រាប់គណនីនេះបានទេ។",
  "The selected chat is no longer available.": "ការជជែកដែលបានជ្រើសរើសលែងមានទៀតហើយ។",
  "Group chat": "ការជជែកជាក្រុម",
  "No chats yet. Start one or create a group.": "មិនទាន់មានការជជែកទេ។ ចាប់ផ្តើមជជែក ឬបង្កើតក្រុម។",
  "You": "អ្នក",
  "Chat member": "សមាជិកជជែក",
  "Direct chat": "ការជជែកឯកជន",
  "More shelf options": "ជម្រើសធ្នើសៀវភៅបន្ថែម",
  "Featured book covers": "គម្របសៀវភៅពិសេស",
  "Dreamora home": "ទំព័រដើម Dreamora",
  "The Glass Orchard book": "សៀវភៅ The Glass Orchard",
  "Where the Light Begins book": "សៀវភៅ Where the Light Begins",
  "Open profile": "បើកប្រវត្តិរូប",
  "Import, export, and print": "នាំចូល នាំចេញ និងបោះពុម្ព",
  "Screenplay title page": "ទំព័រចំណងជើងអត្ថបទភាពយន្ត",
  "Allow pop-ups to print or save your document as PDF": "អនុញ្ញាតផ្ទាំងលេចឡើង ដើម្បីបោះពុម្ព ឬរក្សាទុកឯកសារជា PDF",
  "Could not read that document as text": "មិនអាចអានឯកសារនេះជាអត្ថបទបានទេ",
  "Could not read that document": "មិនអាចអានឯកសារនេះបានទេ",
  "Publish a novel from the novel writer": "សូមបោះពុម្ពប្រលោមលោកពីកម្មវិធីសរសេរប្រលោមលោក",
  "Write something before publishing": "សូមសរសេរអត្ថបទមុនពេលបោះពុម្ព",
  "Choose image files to add photos": "សូមជ្រើសរើសឯកសាររូបភាពដើម្បីបន្ថែមរូបថត",
  "Photo added to this chapter": "បានបន្ថែមរូបថតទៅក្នុងជំពូកនេះ",
  "Photo removed": "បានលុបរូបថត",
  "Search updated": "បានធ្វើបច្ចុប្បន្នភាពការស្វែងរក",
  "Text changes saved": "បានរក្សាទុកការកែប្រែអត្ថបទ",
  "Only the site owner can edit text": "មានតែម្ចាស់គេហទំព័រប៉ុណ្ណោះដែលអាចកែសម្រួលអត្ថបទបាន",
  "Click text to edit it": "ចុចលើអត្ថបទដើម្បីកែសម្រួល",
  "Finished editing text": "បានបញ្ចប់ការកែសម្រួលអត្ថបទ",
  "Logged out": "បានចាកចេញពីគណនី",
  "Log in before saving your profile": "សូមចូលគណនីមុនពេលរក្សាទុកប្រវត្តិរូប",
  "Profile saved": "បានរក្សាទុកប្រវត្តិរូប",
  "You can change your name once every 7 days.": "អ្នកអាចផ្លាស់ប្តូរឈ្មោះបានតែម្តងក្នុងរយៈពេល ៧ ថ្ងៃ។",
  "You can change your profile photo once every 7 days.": "អ្នកអាចផ្លាស់ប្តូររូបថតប្រវត្តិរូបបានតែម្តងក្នុងរយៈពេល ៧ ថ្ងៃ។",
  "Choose a JPG, PNG, or WebP image.": "សូមជ្រើសរើសរូបភាពប្រភេទ JPG, PNG ឬ WebP។",
  "Choose an image smaller than 10 MB.": "សូមជ្រើសរើសរូបភាពដែលមានទំហំតូចជាង ១០ មេកាបៃ។",
  "Could not read the selected image.": "មិនអាចអានរូបភាពដែលបានជ្រើសរើសទេ។",
  "This image could not be opened.": "មិនអាចបើករូបភាពនេះបានទេ។",
  "This image could not be processed.": "មិនអាចដំណើរការរូបភាពនេះបានទេ។",
  "Your profile could not be saved.": "មិនអាចរក្សាទុកប្រវត្តិរូបរបស់អ្នកបានទេ។",
  "An account with this email already exists. Please log in.": "មានគណនីប្រើអ៊ីមែលនេះរួចហើយ។ សូមចូលគណនី។",
  "Email or password is incorrect.": "អ៊ីមែល ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវទេ។",
  "Opening The Silent Map": "កំពុងបើក The Silent Map",
  "Importing replaces the current section, or replaces all sections when the file contains Act or Chapter headings. Continue?": "ការនាំចូលនឹងជំនួសជំពូកបច្ចុប្បន្ន ឬជំនួសគ្រប់ជំពូក ប្រសិនបើឯកសារមានចំណងជើងឈុត ឬជំពូក។ តើបន្តទេ?",
  "Sign in or create an account": "ចូល ឬបង្កើតគណនី",
  "account": "គណនី"
};
const translatedTextNodes = new WeakMap();
const translatedAttributes = new WeakMap();
const translatedValues = new WeakMap();
let currentLanguage = "en";

function translateUiText(text, language = currentLanguage) {
  if (language !== "km") return text;
  const trimmed = text.trim();
  if (uiTranslations[trimmed]) return text.replace(trimmed, uiTranslations[trimmed]);
  let match = text.match(/^(.+) started following you\.$/);
  if (match) return `${match[1]} បានចាប់ផ្តើមតាមដានអ្នក។`;
  match = text.match(/^(.+) liked "(.+)"\.$/);
  if (match) return `${match[1]} ចូលចិត្ត "${match[2]}"។`;
  match = text.match(/^(.+) commented on "(.+)"\.$/);
  if (match) return `${match[1]} បានបញ្ចេញមតិលើ "${match[2]}"។`;
  match = text.match(/^(.+) replied to your comment on "(.+)"\.$/);
  if (match) return `${match[1]} បានឆ្លើយតបមតិយោបល់របស់អ្នកលើ "${match[2]}"។`;
  match = text.match(/^Following (.+)$/);
  if (match) return `កំពុងតាមដាន ${match[1]}`;
  match = text.match(/^Unfollowed (.+)$/);
  if (match) return `បានឈប់តាមដាន ${match[1]}`;
  match = text.match(/^No local Dreamora account matched "(.+)"\.$/);
  if (match) return `រកមិនឃើញគណនី Dreamora ក្នុងកម្មវិធីរុករកនេះដែលត្រូវនឹង "${match[1]}" ទេ។`;
  match = text.match(/^Exported (TXT|MD|DOCX) with English and Khmer text support$/);
  if (match) return `បាននាំចេញ ${match[1]} ដែលគាំទ្រអត្ថបទអង់គ្លេស និងខ្មែរ`;
  match = text.match(/^Imported into (the current act|the current chapter)$/);
  if (match) return match[1] === "the current act" ? "បាននាំចូលទៅក្នុងឈុតបច្ចុប្បន្ន" : "បាននាំចូលទៅក្នុងជំពូកបច្ចុប្បន្ន";
  match = text.match(/^Imported (\d+) (acts|chapters)$/);
  if (match) return `បាននាំចូល ${match[1]} ${match[2] === "acts" ? "ឈុត" : "ជំពូក"}`;
  match = text.match(/^Opening "(.+)"$/);
  if (match) return `កំពុងបើក "${match[1]}"`;
  match = text.match(/^No published books match "(.+)"\.$/);
  if (match) return `រកមិនឃើញសៀវភៅដែលត្រូវនឹង "${match[1]}" ទេ។`;
  match = text.match(/^"(.+)" published to Read Books$/);
  if (match) return `បានបោះពុម្ព "${match[1]}" ទៅកាន់ផ្នែកអានសៀវភៅ`;
  match = text.match(/^Welcome to Dreamora, (.+)$/);
  if (match) return `សូមស្វាគមន៍មកកាន់ Dreamora, ${match[1]}`;
  match = text.match(/^Welcome back, (.+)$/);
  if (match) return `សូមស្វាគមន៍មកវិញ, ${match[1]}`;
  match = text.match(/^Read (.+)$/);
  if (match) return `អាន ${match[1]}`;
  match = text.match(/^Remove (.+)$/);
  if (match) return `ដកចេញ ${match[1]}`;
  match = text.match(/^(.+) account$/);
  if (match) return `គណនី ${match[1]}`;
  match = text.match(/^Act (One|Two|Three|\d+)$/);
  if (match) {
    const acts = { One: "ទីមួយ", Two: "ទីពីរ", Three: "ទីបី" };
    return `ឈុត ${acts[match[1]] || match[1]}`;
  }
  match = text.match(/^Chapter (.+)$/);
  if (match) return `ជំពូក ${match[1]}`;
  match = text.match(/^(\d+) photos added to this chapter$/);
  if (match) return `បានបន្ថែមរូបថត ${match[1]} សន្លឹកទៅក្នុងជំពូកនេះ`;
  match = text.match(/^Remove photo: (.+)$/);
  if (match) return `លុបរូបថត៖ ${match[1]}`;
  match = text.match(/^Move photo earlier: (.+)$/);
  if (match) return `ផ្លាស់ទីរូបថតមុន៖ ${match[1]}`;
  match = text.match(/^Move photo later: (.+)$/);
  if (match) return `ផ្លាស់ទីរូបថតបន្ទាប់៖ ${match[1]}`;
  return text;
}

function translatePage(language = currentLanguage) {
  currentLanguage = language;
  document.documentElement.lang = language;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    if (node.parentElement?.closest("[data-no-translate]")) continue;
    let state = translatedTextNodes.get(node);
    if (!state || node.nodeValue !== state.translated) {
      state = { source: node.nodeValue, translated: node.nodeValue };
      translatedTextNodes.set(node, state);
    }
    state.translated = translateUiText(state.source, language);
    node.nodeValue = state.translated;
  }

  const attributes = ["placeholder", "aria-label", "title", "alt"];
  document.querySelectorAll("body *").forEach(element => {
    attributes.forEach(attribute => {
      if (!element.hasAttribute(attribute)) return;
      let state = translatedAttributes.get(element);
      if (!state) {
        state = {};
        translatedAttributes.set(element, state);
      }
      const current = element.getAttribute(attribute);
      if (!state[attribute] || current !== state[attribute].translated) {
        state[attribute] = { source: current, translated: current };
      }
      state[attribute].translated = translateUiText(state[attribute].source, language);
      element.setAttribute(attribute, state[attribute].translated);
    });
  });
  const chapterTitle = document.getElementById("chapterTitleInput");
  if (chapterTitle) {
    let state = translatedValues.get(chapterTitle);
    if (!state || chapterTitle.value !== state.translated) {
      state = { source: chapterTitle.value, translated: chapterTitle.value };
      translatedValues.set(chapterTitle, state);
    }
    state.translated = translateUiText(state.source, language);
    chapterTitle.value = state.translated;
  }
  const title = document.querySelector("title");
  if (title) title.textContent = language === "km"
    ? "Dreamora by Kimyean - សៀវភៅ និងការសរសេរ"
    : "Dreamora by Kimyean - Books & Writing";
  const description = document.querySelector('meta[name="description"]');
  if (description) description.content = language === "km"
    ? "ស្វែងរកសៀវភៅល្អៗ និងសរសេរប្រលោមលោករបស់អ្នកនៅ Dreamora by Kimyean។"
    : "Discover remarkable books and write your next novel at Dreamora by Kimyean.";
}

function applyLanguage(language) {
  localStorage.setItem("dreamoraLanguage", language);
  translatePage(language);
}

function openAuth(tab = "signup") {
  const overlay = document.getElementById("authOverlay");
  overlay.classList.add("open");
  overlay.setAttribute("aria-hidden", "false");
  document.querySelector(`[data-auth-tab="${tab}"]`)?.click();
  window.setTimeout(() => document.querySelector(tab === "login" ? "#loginEmail" : "#signupName")?.focus(), 100);
}

function closeAuth() {
  document.getElementById("authOverlay").classList.remove("open");
  document.getElementById("authOverlay").setAttribute("aria-hidden", "true");
}

function switchAuthTab(tab) {
  document.querySelectorAll(".auth-tab").forEach(button => button.classList.toggle("active", button.dataset.authTab === tab));
  document.getElementById("signupForm").hidden = tab !== "signup";
  document.getElementById("loginForm").hidden = tab !== "login";
  document.getElementById("authTitle").textContent = tab === "login" ? "Welcome back" : "Create your account";
  document.getElementById("authSubtitle").textContent = tab === "login"
    ? "Log in to continue writing and reading."
    : "Write stories, discover books, and publish your work.";
  document.getElementById("authMessage").textContent = "";
  translatePage(currentLanguage);
}

function updateProfile(account) {
  renderProfileButton(account);
}

function renderBooks(query = "") {
  const grid = document.getElementById("bookGrid");
  const books = getPublishedBooks();
  const readerId = getReaderId();
  const savedIds = new Set(getSavedBookIds().map(String));
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = books.filter(book => {
    const matchesCategory = activeCategory === "All" || book.category === activeCategory;
    const searchableText = `${book.title} ${book.author} ${book.category} ${book.content || ""}`.toLowerCase();
    const matchesSearch = !normalizedQuery || searchableText.includes(normalizedQuery);
    return matchesCategory && matchesSearch;
  });
  const commentsChanged = filtered.reduce((changed, book) => ensureCommentMetadata(book) || changed, false);
  if (commentsChanged) savePublishedBooks(books);

  document.querySelector(".featured-section")?.classList.toggle("no-published-feature", true);
  document.querySelector(".reading-panel")?.classList.toggle("no-published-books", true);
  document.querySelector(".store-shell")?.classList.toggle("published-empty", books.length === 0);

  if (!filtered.length) {
    grid.innerHTML = normalizedQuery
      ? `<div class="published-empty-state"><i data-lucide="search-x"></i><h3>No books found</h3><p>No published books match "${escapeHtml(query.trim())}".</p></div>`
      : '<div class="published-empty-state"><i data-lucide="book-open"></i><h3>No published books yet</h3><p>Books appear here when a writer publishes a novel.</p></div>';
    window.lucide?.createIcons?.();
    translatePage(currentLanguage);
    return;
  }

  grid.innerHTML = filtered.map(book => {
    const bookId = escapeHtml(String(book.id));
    const title = escapeHtml(book.title || "Untitled Novel");
    const author = escapeHtml(book.author || "Guest Writer");
    const likedBy = Array.isArray(book.likedBy) ? book.likedBy : [];
    const comments = Array.isArray(book.comments) ? book.comments : [];
    const isLiked = likedBy.includes(readerId);
    const isSaved = savedIds.has(String(book.id));
    const rootComments = comments.filter(comment =>
      !comment.parentId || !comments.some(parent => String(parent.id) === String(comment.parentId))
    ).sort((left, right) => new Date(right.createdAt || 0) - new Date(left.createdAt || 0));
    const commentMarkup = rootComments.length
      ? rootComments.map(comment => renderBookThread(comment, comments, book.id)).join("")
      : '<p class="comments-empty">No comments yet. Start the conversation.</p>';
    const authorId = getBookAuthorId(book);
    const followMarkup = authorId !== readerId
      ? `<button type="button" class="follow-author-button" data-follow-author="${escapeHtml(authorId)}" data-follow-name="${author}">${isFollowingAuthor(authorId, readerId) ? "Following" : "Follow"}</button>`
      : "";
    return `
      <article class="book-card">
        <div class="book-image">
          <div class="published-cover"><span>Dreamora</span><strong>${title}</strong></div>
          <button class="add-to-cart" data-id="${bookId}" aria-label="Read ${title}"><i data-lucide="book-open"></i></button>
        </div>
        <div class="book-meta">
          <h3>${title}</h3>
          <div class="book-author-row"><p data-no-translate>${author}</p>${followMarkup}</div>
        </div>
        <div class="book-actions">
          <button class="book-action book-like${isLiked ? " liked" : ""}" type="button" data-like-book="${bookId}" aria-pressed="${isLiked}">
            <i data-lucide="heart"></i><span>${isLiked ? "Liked" : "Like"}</span><span class="book-action-count">${likedBy.length}</span>
          </button>
          <button class="book-action" type="button" data-toggle-comments="${bookId}" aria-expanded="${openCommentBookIds.has(String(book.id))}">
            <i data-lucide="message-circle"></i><span>Comment</span><span class="book-action-count">${comments.length}</span>
          </button>
          <button class="book-action${isSaved ? " saved" : ""}" type="button" data-save-book="${bookId}" aria-pressed="${isSaved}">
            <i data-lucide="${isSaved ? "bookmark-check" : "bookmark-plus"}"></i><span>${isSaved ? "Saved" : "Save for later"}</span>
          </button>
        </div>
        <section class="book-comments" data-comment-panel="${bookId}" ${openCommentBookIds.has(String(book.id)) ? "" : "hidden"}>
          <div class="book-comment-list">${commentMarkup}</div>
          <form class="book-comment-form" data-comment-form="${bookId}">
            <textarea name="comment" rows="2" maxlength="1000" placeholder="Write a comment..." aria-label="Write a comment" required></textarea>
            <button type="submit" class="primary-button"><i data-lucide="send"></i><span>Post comment</span></button>
          </form>
        </section>
      </article>
    `;
  }).join("");

  window.lucide?.createIcons?.();
  translatePage(currentLanguage);
}

function showView(viewName) {
  document.querySelectorAll(".view").forEach(view => view.classList.remove("active"));
  document.querySelectorAll(".nav-link").forEach(link => link.classList.remove("active"));
  document.getElementById(`${viewName}View`).classList.add("active");
  document.querySelector(`.nav-link[data-view="${viewName}"]`)?.classList.add("active");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = translateUiText(message);
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2200);
}

function showChatNotice(message) {
  const notice = document.getElementById("chatSetupNotice");
  notice.textContent = translateUiText(message);
  notice.hidden = false;
}

function setChatStatus(message, target = "chatListStatus") {
  const status = document.getElementById(target);
  if (status) status.textContent = translateUiText(message);
}

function getLocalChats() {
  try {
    const chats = JSON.parse(localStorage.getItem(localChatsKey) || "[]");
    if (!Array.isArray(chats)) throw new Error("Chat storage is not a list.");
    return chats;
  } catch (error) {
    console.error("Could not read local Chat data.", error);
    setChatStatus("Could not read local chat data.");
    return null;
  }
}

function saveLocalChats(chats) {
  try {
    localStorage.setItem(localChatsKey, JSON.stringify(chats));
    return true;
  } catch (error) {
    console.error("Could not save local Chat data.", error);
    setChatStatus("Could not save local chats. Check browser storage.");
    return false;
  }
}

function getLocalChatUser(account) {
  if (!account?.email) return null;
  return {
    id: `account:${account.email.toLowerCase()}`,
    name: account.name || account.email,
    email: account.email.toLowerCase()
  };
}

function findLocalChatAccount(value) {
  const query = value.trim().toLowerCase();
  if (!query) return { account: null, error: "Enter an account name or email." };
  const accounts = getAccounts();
  const byEmail = accounts.find(account => account.email?.toLowerCase() === query);
  if (byEmail) return { account: byEmail, error: "" };
  const byName = accounts.filter(account => account.name?.trim().toLowerCase() === query);
  if (byName.length === 1) return { account: byName[0], error: "" };
  if (byName.length > 1) return { account: null, error: "Several accounts use this name. Enter the email instead." };
  return { account: null, error: `No local Dreamora account matched "${value.trim()}".` };
}

function chatMemberFromAccount(account) {
  return {
    user_id: `account:${account.email.toLowerCase()}`,
    display_name: account.name || account.email
  };
}

function localChatMemberName(userId, room = activeChatRoom) {
  const account = getAccounts().find(item => `account:${item.email?.toLowerCase()}` === userId);
  if (account?.name) return account.name;
  const member = (room?.members || []).find(item => item.user_id === userId);
  return member?.display_name || translateUiText("Chat member");
}

function chatRoomTitle(room) {
  if (room.is_group) return room.name || translateUiText("Group chat");
  const otherMember = (room.members || []).find(member => member.user_id !== chatUser?.id);
  return otherMember ? localChatMemberName(otherMember.user_id, room) : translateUiText("Direct chat");
}

function chatSenderName(senderId) {
  if (senderId === chatUser?.id) return translateUiText("You");
  return localChatMemberName(senderId);
}

function renderChatRooms() {
  const list = document.getElementById("chatRoomList");
  if (!chatRooms.length) {
    list.innerHTML = `<p class="chat-empty-list">${escapeHtml(translateUiText("No chats yet. Start one or create a group."))}</p>`;
    return;
  }
  list.innerHTML = chatRooms.map(room => `
    <button class="chat-room-button${activeChatRoom?.id === room.id ? " active" : ""}" type="button"
      data-chat-room="${escapeHtml(String(room.id))}" aria-pressed="${activeChatRoom?.id === room.id}">
      <i data-lucide="${room.is_group ? "users" : "message-circle"}"></i>
      <span data-no-translate>${escapeHtml(chatRoomTitle(room))}</span>
    </button>
  `).join("");
  window.lucide?.createIcons?.();
}

function renderChatMessage(message) {
  const ownMessage = message.sender_id === chatUser?.id;
  const sentAt = new Date(message.created_at);
  const time = Number.isNaN(sentAt.getTime()) ? "" : sentAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return `
    <article class="chat-message${ownMessage ? " own" : ""}" data-message-id="${escapeHtml(String(message.id))}">
      <div class="chat-message-meta"><strong data-no-translate>${escapeHtml(chatSenderName(message.sender_id))}</strong><time>${escapeHtml(time)}</time></div>
      <p data-no-translate>${escapeHtml(message.body || "")}</p>
    </article>
  `;
}

function renderChatMessages() {
  const messages = Array.isArray(activeChatRoom?.messages) ? activeChatRoom.messages : [];
  const container = document.getElementById("chatMessages");
  container.innerHTML = messages.map(renderChatMessage).join("");
  container.scrollTop = container.scrollHeight;
}

function openChatRoom(room) {
  if (!room) {
    setChatStatus("The selected chat is no longer available.");
    return;
  }
  const selectedRoom = chatRooms.find(item => item.id === room.id);
  if (!selectedRoom) {
    setChatStatus("The selected chat is no longer available.");
    return;
  }
  activeChatRoom = selectedRoom;
  document.getElementById("chatAppPanel").classList.add("has-active-chat");
  document.getElementById("chatEmptyState").hidden = true;
  document.getElementById("chatActivePanel").hidden = false;
  document.getElementById("activeChatTitle").textContent = chatRoomTitle(selectedRoom);
  document.getElementById("chatSendStatus").textContent = "";
  renderChatMessages();
  renderChatRooms();
}

function loadChatRooms() {
  if (!chatUser) return;
  const savedChats = getLocalChats();
  if (!savedChats) {
    chatRooms = [];
    renderChatRooms();
    return;
  }
  const activeId = activeChatRoom?.id;
  chatRooms = savedChats
    .filter(room => room && Array.isArray(room.members) && room.members.some(member => member?.user_id === chatUser.id))
    .sort((left, right) => new Date(right.updated_at || right.created_at) - new Date(left.updated_at || left.created_at));
  document.getElementById("chatListStatus").textContent = "";
  renderChatRooms();
  if (activeId) {
    const refreshedRoom = chatRooms.find(room => room.id === activeId);
    if (refreshedRoom) openChatRoom(refreshedRoom);
    else {
      activeChatRoom = null;
      document.getElementById("chatAppPanel").classList.remove("has-active-chat");
      document.getElementById("chatActivePanel").hidden = true;
      document.getElementById("chatEmptyState").hidden = false;
    }
  }
}

function setChatSession(account) {
  const nextUser = getLocalChatUser(account);
  const sameUser = chatUser?.id === nextUser?.id;
  chatUser = nextUser;
  document.getElementById("chatSetupNotice").hidden = false;
  document.getElementById("chatAuthMessage").textContent = "";
  if (!chatUser) {
    activeChatRoom = null;
    chatRooms = [];
    document.getElementById("chatAuthPanel").hidden = false;
    document.getElementById("chatAppPanel").hidden = true;
    document.getElementById("chatSessionActions").hidden = true;
    document.getElementById("chatRoomList").innerHTML = "";
    document.getElementById("chatEmptyState").hidden = false;
    document.getElementById("chatActivePanel").hidden = true;
    document.getElementById("chatAppPanel").classList.remove("has-active-chat");
    return;
  }

  document.getElementById("chatAuthPanel").hidden = true;
  document.getElementById("chatAppPanel").hidden = false;
  document.getElementById("chatSessionActions").hidden = false;
  document.getElementById("chatCurrentUser").textContent = chatUser.name;
  if (!sameUser) {
    activeChatRoom = null;
    document.getElementById("chatAppPanel").classList.remove("has-active-chat");
    document.getElementById("chatEmptyState").hidden = false;
    document.getElementById("chatActivePanel").hidden = true;
  }
  loadChatRooms();
}

function openChat() {
  showView("chat");
  showChatNotice("Chat is saved only in this browser and will not sync to other devices.");
  setChatSession(getCurrentAccount());
}

function setChatCreateForm(formId) {
  const directForm = document.getElementById("directChatForm");
  const groupForm = document.getElementById("groupChatForm");
  const selectedForm = document.getElementById(formId);
  const shouldOpen = selectedForm.hidden;
  directForm.hidden = formId !== "directChatForm" || !shouldOpen;
  groupForm.hidden = formId !== "groupChatForm" || !shouldOpen;
  document.getElementById("chatListStatus").textContent = "";
}

function newLocalChatId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function saveLocalChatRoom(room) {
  const chats = getLocalChats();
  if (!chats) return false;
  chats.unshift(room);
  if (!saveLocalChats(chats)) return false;
  loadChatRooms();
  openChatRoom(chatRooms.find(item => item.id === room.id));
  return true;
}

function createDirectChat(identifier, form) {
  if (!chatUser) {
    setChatStatus("Log in to use Chat");
    return;
  }
  const result = findLocalChatAccount(identifier);
  if (!result.account) {
    setChatStatus(result.error);
    return;
  }
  const otherMember = chatMemberFromAccount(result.account);
  if (otherMember.user_id === chatUser.id) {
    setChatStatus("You cannot start a chat with yourself.");
    return;
  }
  const chats = getLocalChats();
  if (!chats) return;
  const memberIds = [chatUser.id, otherMember.user_id].sort();
  const existingRoom = chats.find(room =>
    room &&
    !room.is_group &&
    Array.isArray(room.members) &&
    room.members.map(member => member.user_id).sort().join("|") === memberIds.join("|")
  );
  form.reset();
  form.hidden = true;
  if (existingRoom) {
    loadChatRooms();
    openChatRoom(chatRooms.find(room => room.id === existingRoom.id));
    return;
  }
  saveLocalChatRoom({
    id: newLocalChatId(),
    name: "",
    is_group: false,
    members: [chatMemberFromAccount(getCurrentAccount()), otherMember],
    messages: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
}

function createGroupChat(name, identifiers, form) {
  if (!chatUser) {
    setChatStatus("Log in to use Chat");
    return;
  }
  const groupName = name.trim();
  if (!groupName) {
    setChatStatus("Enter a group name.");
    return;
  }
  const accounts = [];
  for (const identifier of identifiers) {
    const result = findLocalChatAccount(identifier);
    if (!result.account) {
      setChatStatus(result.error);
      return;
    }
    if (`account:${result.account.email.toLowerCase()}` !== chatUser.id) accounts.push(result.account);
  }
  const uniqueAccounts = [...new Map(accounts.map(account => [account.email.toLowerCase(), account])).values()];
  if (!uniqueAccounts.length) {
    setChatStatus("Add at least one other account to the group.");
    return;
  }
  const room = {
    id: newLocalChatId(),
    name: groupName,
    is_group: true,
    members: [
      chatMemberFromAccount(getCurrentAccount()),
      ...uniqueAccounts.map(chatMemberFromAccount)
    ],
    messages: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
  form.reset();
  form.hidden = true;
  saveLocalChatRoom(room);
}

function sendChatMessage(event) {
  event.preventDefault();
  const input = document.getElementById("chatMessageInput");
  const body = input.value.trim();
  if (!body || !activeChatRoom || !chatUser) return;
  const chats = getLocalChats();
  if (!chats) return;
  const room = chats.find(item => item.id === activeChatRoom.id);
  if (!room) {
    setChatStatus("The selected chat is no longer available.", "chatSendStatus");
    loadChatRooms();
    return;
  }
  if (!Array.isArray(room.messages)) room.messages = [];
  room.messages.push({
    id: newLocalChatId(),
    room_id: room.id,
    sender_id: chatUser.id,
    body,
    created_at: new Date().toISOString()
  });
  room.updated_at = new Date().toISOString();
  if (!saveLocalChats(chats)) {
    setChatStatus("Could not save local chats. Check browser storage.", "chatSendStatus");
    loadChatRooms();
    return;
  }
  input.value = "";
  loadChatRooms();
  input.focus();
}

const editableTextSelector = "h1:not([data-no-edit]), h2:not([data-no-edit]), h3:not([data-no-edit]), p:not([data-no-edit]), strong:not([data-no-edit]), small:not([data-no-edit]), .eyebrow:not([data-no-edit]), .nav-link, .category-tab";
const editableTextStorageKey = "dreamoraEditableText";

function getEditableTextKey(element) {
  return element.dataset.editKey || [...document.querySelectorAll(editableTextSelector)]
    .filter(item => item.closest(".auth-overlay") === null)
    .indexOf(element)
    .toString();
}

function restoreEditableText() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(editableTextStorageKey) || "{}");
  } catch {
    saved = {};
  }

  document.querySelectorAll(editableTextSelector).forEach(element => {
    if (element.closest(".auth-overlay")) return;
    const key = getEditableTextKey(element);
    if (typeof saved[key] === "string") element.textContent = saved[key];
  });
}

function saveEditableText() {
  const saved = {};
  document.querySelectorAll(editableTextSelector).forEach(element => {
    if (element.closest(".auth-overlay")) return;
    saved[getEditableTextKey(element)] = element.textContent.trim();
  });
  localStorage.setItem(editableTextStorageKey, JSON.stringify(saved));
  showToast("Text changes saved");
}

function setTextEditing(enabled) {
  if (!isSiteOwner()) {
    showToast("Only the site owner can edit text");
    return;
  }
  const button = document.getElementById("editTextButton");
  document.body.classList.toggle("site-editing", enabled);
  button.classList.toggle("active", enabled);
  button.setAttribute("aria-pressed", String(enabled));
  button.innerHTML = enabled
    ? '<i data-lucide="check"></i><span>Done</span>'
    : '<i data-lucide="pencil"></i><span>Edit text</span>';

  document.querySelectorAll(editableTextSelector).forEach(element => {
    if (element.closest(".auth-overlay")) return;
    element.contentEditable = enabled ? "true" : "false";
  });
  window.lucide?.createIcons?.();
  translatePage(currentLanguage);
  showToast(enabled ? "Click text to edit it" : "Finished editing text");
  if (!enabled) saveEditableText();
}

function updateWordCount() {
  const area = document.getElementById("writingArea");
  const text = area.value.trim();
  const words = text ? text.split(/\s+/).length : 0;
  area.lang = /[\u1780-\u17FF]/.test(text) ? "km" : "en";
  document.getElementById("wordCount").textContent = words;
  area.style.height = "auto";
  area.style.height = `${Math.max(480, area.scrollHeight)}px`;
  document.getElementById("saveStatus").innerHTML = `<i data-lucide="check"></i> ${translateUiText("Saved")}`;
  window.lucide?.createIcons?.();
}

window.addEventListener("DOMContentLoaded", () => {
  window.lucide?.createIcons?.();
  applyLanguage(localStorage.getItem("dreamoraLanguage") || "en");
  document.getElementById("scriptLanguageToggle").classList.toggle("active", currentLanguage === "km");
  renderBooks();
  renderSavedBooks();
  restoreEditableText();
  translatePage(currentLanguage);
  updateWordCount();
  updateNotificationCount();

  const editTextButton = document.getElementById("editTextButton");
  if (editTextButton) {
    editTextButton.addEventListener("click", event => {
      const enabled = event.currentTarget.getAttribute("aria-pressed") !== "true";
      setTextEditing(enabled);
    });
  }

  document.addEventListener("input", event => {
    if (!document.body.classList.contains("site-editing")) return;
    if (!event.target.matches(editableTextSelector)) return;
    clearTimeout(saveEditableText.timer);
    saveEditableText.timer = setTimeout(saveEditableText, 500);
  });

  const currentAccount = getCurrentAccount();
  if (!localStorage.getItem("dreamoraOwnerEmail")) {
    const accounts = getAccounts();
    if (accounts.length) localStorage.setItem("dreamoraOwnerEmail", accounts[0].email);
  }
  updateProfile(currentAccount ? getProfileData(currentAccount) : null);
  updateTextEditingControl();
  updateNotificationCount();

  document.querySelectorAll(".auth-tab").forEach(button => {
    button.addEventListener("click", () => switchAuthTab(button.dataset.authTab));
  });
  document.getElementById("closeAuth").addEventListener("click", closeAuth);
  document.getElementById("profileButton").addEventListener("click", () => {
    openProfile();
  });
  document.getElementById("notificationsButton").addEventListener("click", () => {
    showView("notifications");
    renderNotifications();
  });
  document.getElementById("markNotificationsRead").addEventListener("click", () => {
    const readerId = getReaderId();
    const notifications = getNotifications().map(item =>
      item.recipientId === readerId ? { ...item, read: true } : item
    );
    if (!saveNotifications(notifications)) return;
    updateNotificationCount();
    renderNotifications();
  });
  document.getElementById("notificationsList").addEventListener("click", event => {
    const item = event.target.closest("[data-open-notification]");
    if (item) openNotification(item.dataset.openNotification);
  });
  document.querySelectorAll("[data-connection-list]").forEach(button => {
    button.addEventListener("click", () => renderProfileConnections(button.dataset.connectionList));
  });
  document.getElementById("profileConnectionsList").addEventListener("click", event => {
    const button = event.target.closest("[data-follow-author]");
    if (button) toggleFollowAuthor(button.dataset.followAuthor, button.dataset.followName);
  });
  document.getElementById("closeProfile").addEventListener("click", closeProfile);
  document.getElementById("profileLoginButton").addEventListener("click", () => {
    closeProfile();
    openAuth("login");
  });
  document.getElementById("profileLogoutButton").addEventListener("click", () => {
    localStorage.removeItem("dreamoraSession");
    updateProfile(null);
    updateTextEditingControl();
    updateNotificationCount();
    if (document.getElementById("chatView").classList.contains("active")) setChatSession(null);
    renderSavedBooks();
    closeProfile();
    showToast("Logged out");
  });
  document.getElementById("profileLanguage").addEventListener("change", event => {
    applyLanguage(event.target.value);
  });
  document.getElementById("profilePhotoInput").addEventListener("change", async event => {
    const input = event.currentTarget;
    const file = input.files[0];
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      input.value = "";
      showToast("Choose a JPG, PNG, or WebP image.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      input.value = "";
      showToast("Choose an image smaller than 10 MB.");
      return;
    }
    try {
      pendingProfilePhoto = await prepareProfilePhoto(file);
      renderProfileAvatar(document.getElementById("profileName").value, pendingProfilePhoto);
    } catch (message) {
      pendingProfilePhoto = null;
      input.value = "";
      showToast(String(message));
    }
  });
  document.getElementById("profileName").addEventListener("input", event => {
    if (pendingProfilePhoto) return;
    const account = getProfileData(getCurrentAccount());
    renderProfileAvatar(event.currentTarget.value, account.profilePhoto);
  });
  document.getElementById("profileForm").addEventListener("submit", event => {
    event.preventDefault();
    const session = getCurrentAccount();
    if (!session) {
      showToast("Log in before saving your profile");
      closeProfile();
      openAuth("login");
      return;
    }

    const existingProfile = getProfileData(session);
    const name = document.getElementById("profileName").value.trim();
    const nameChanged = Boolean(name && name !== existingProfile.name);
    const photoChanged = Boolean(pendingProfilePhoto && pendingProfilePhoto !== existingProfile.profilePhoto);
    if (nameChanged && !canChangeProfileItem(existingProfile.nameChangedAt)) {
      showToast("You can change your name once every 7 days.");
      return;
    }
    if (photoChanged && !canChangeProfileItem(existingProfile.profilePhotoChangedAt)) {
      showToast("You can change your profile photo once every 7 days.");
      return;
    }

    const changedAt = Date.now();
    const profile = {
      phone: document.getElementById("profilePhone").value.trim(),
      bio: document.getElementById("profileBio").value.trim(),
      language: document.getElementById("profileLanguage").value,
      instagram: document.getElementById("profileInstagram").value.trim(),
      tiktok: document.getElementById("profileTiktok").value.trim(),
      facebook: document.getElementById("profileFacebook").value.trim()
    };
    if (nameChanged) {
      profile.name = name;
      profile.nameChangedAt = changedAt;
    }
    if (photoChanged) {
      profile.profilePhoto = pendingProfilePhoto;
      profile.profilePhotoChangedAt = changedAt;
    }

    const accounts = getAccounts();
    const accountIndex = accounts.findIndex(account => account.email === session.email);
    const sessionProfile = { ...existingProfile };
    const updatedSession = { ...sessionProfile, ...profile };
    try {
      if (accountIndex >= 0) {
        accounts[accountIndex] = { ...accounts[accountIndex], ...profile };
        localStorage.setItem("dreamoraAccounts", JSON.stringify(accounts));
      }
      localStorage.setItem("dreamoraSession", JSON.stringify(updatedSession));
    } catch {
      showToast("Your profile could not be saved.");
      return;
    }
    updateProfile(updatedSession);
    updateTextEditingControl();
    applyLanguage(profile.language);
    pendingProfilePhoto = null;
    document.getElementById("profilePhotoInput").value = "";
    renderProfileAvatar(updatedSession.name, updatedSession.profilePhoto);
    showToast("Profile saved");
    closeProfile();
  });

  document.getElementById("signupForm").addEventListener("submit", async event => {
    event.preventDefault();
    const name = document.getElementById("signupName").value.trim();
    const email = document.getElementById("signupEmail").value.trim().toLowerCase();
    const password = document.getElementById("signupPassword").value;
    const message = document.getElementById("authMessage");
    const accounts = getAccounts();

    if (accounts.some(account => account.email === email)) {
      message.textContent = translateUiText("An account with this email already exists. Please log in.");
      return;
    }

    if (!supportsSecurePasswordStorage()) {
      message.textContent = translateUiText("Secure password storage isn't available in this browser. Use HTTPS or http://127.0.0.1.");
      return;
    }

    let credentials;
    try {
      credentials = await createPasswordCredentials(password);
    } catch (error) {
      console.error("Could not securely store the new account password.", error);
      message.textContent = translateUiText("Secure password storage isn't available in this browser. Use HTTPS or http://127.0.0.1.");
      return;
    }
    const account = { name, email, ...credentials };
    accounts.push(account);
    try {
      localStorage.setItem("dreamoraAccounts", JSON.stringify(accounts));
    } catch (error) {
      console.error("Could not save the new account.", error);
      message.textContent = translateUiText("Could not save the account. Check available browser storage.");
      return;
    }
    if (!localStorage.getItem("dreamoraOwnerEmail")) {
      localStorage.setItem("dreamoraOwnerEmail", email);
    }
    localStorage.setItem("dreamoraSession", JSON.stringify({ name, email }));
    updateProfile({ name, email });
    updateTextEditingControl();
    updateNotificationCount();
    renderSavedBooks();
    if (document.getElementById("chatView").classList.contains("active")) setChatSession(getCurrentAccount());
    closeAuth();
    showToast(`Welcome to Dreamora, ${name}`);
  });

  document.getElementById("loginForm").addEventListener("submit", async event => {
    event.preventDefault();
    const email = document.getElementById("loginEmail").value.trim().toLowerCase();
    const password = document.getElementById("loginPassword").value;
    const message = document.getElementById("authMessage");
    if (!supportsSecurePasswordStorage()) {
      message.textContent = translateUiText("Secure password storage isn't available in this browser. Use HTTPS or http://127.0.0.1.");
      return;
    }

    const accounts = getAccounts();
    const account = accounts.find(item => item.email === email);
    let passwordMatches = false;
    try {
      if (account) {
        passwordMatches = await verifyAccountPassword(account, password);
        if (passwordMatches && account.passwordVersion !== 1) {
          Object.assign(account, await createPasswordCredentials(password));
          delete account.password;
          try {
            localStorage.setItem("dreamoraAccounts", JSON.stringify(accounts));
          } catch (error) {
            console.error("Could not migrate the legacy account password.", error);
            message.textContent = translateUiText("Could not securely update this account. Please try again.");
            return;
          }
        }
      }
    } catch (error) {
      console.error("Could not verify the account password.", error);
      message.textContent = translateUiText("Secure password storage isn't available in this browser. Use HTTPS or http://127.0.0.1.");
      return;
    }

    if (!account || !passwordMatches) {
      message.textContent = translateUiText("Email or password is incorrect.");
      return;
    }

    localStorage.setItem("dreamoraSession", JSON.stringify({ name: account.name, email: account.email }));
    updateProfile(account);
    updateTextEditingControl();
    updateNotificationCount();
    renderSavedBooks();
    if (document.getElementById("chatView").classList.contains("active")) setChatSession(getCurrentAccount());
    closeAuth();
    showToast(`Welcome back, ${account.name}`);
  });

  document.querySelectorAll(".nav-link[data-view]").forEach(button => button.addEventListener("click", () => showView(button.dataset.view)));
  document.querySelector('[data-action="story"]').addEventListener("click", () => {
    configureWritingMode("story");
    showView("writer");
  });
  document.querySelector('[data-action="script"]').addEventListener("click", () => {
    configureWritingMode("script");
    showView("writer");
  });
  document.querySelector('[data-view="store"]').addEventListener("click", () => showView("store"));
  document.querySelector('[data-view="library"]').addEventListener("click", () => {
    showView("library");
    renderSavedBooks();
  });
  document.getElementById("savedBooksGrid").addEventListener("click", event => {
    const button = event.target.closest("[data-remove-saved-book]");
    if (!button) return;
    if (updateSavedBooks(button.dataset.removeSavedBook, false)) {
      renderSavedBooks();
      renderBooks(document.getElementById("searchInput").value);
      showToast("Removed from saved books");
    }
  });
  document.getElementById("publishNovelButton").addEventListener("click", () => {
    publishCurrentNovel();
  });
  document.getElementById("publishFromWriterButton").addEventListener("click", publishCurrentNovel);
  document.getElementById("backToStore").addEventListener("click", () => showView("store"));
  document.getElementById("newStoryButton").addEventListener("click", () => {
    configureWritingMode("story");
    showView("writer");
  });
  document.getElementById("libraryWriteButton").addEventListener("click", () => {
    configureWritingMode("story");
    showView("writer");
  });

  document.getElementById("searchButton").addEventListener("click", () => {
    showView("store");
    const searchPanel = document.getElementById("searchPanel");
    searchPanel.classList.add("open");
    const searchInput = document.getElementById("searchInput");
    searchInput.focus();
    searchInput.select();
  });
  document.getElementById("closeSearch").addEventListener("click", () => {
    document.getElementById("searchPanel").classList.remove("open");
    document.getElementById("searchInput").value = "";
    renderBooks();
  });
  document.getElementById("searchInput").addEventListener("input", event => renderBooks(event.target.value));
  document.getElementById("searchInput").addEventListener("keydown", event => {
    if (event.key === "Escape") {
      document.getElementById("closeSearch").click();
    } else if (event.key === "Enter") {
      event.preventDefault();
      renderBooks(event.currentTarget.value);
      showToast("Search updated");
    }
  });

  document.querySelectorAll(".category-tab").forEach(tab => tab.addEventListener("click", () => {
    document.querySelectorAll(".category-tab").forEach(item => item.classList.remove("active"));
    tab.classList.add("active");
    activeCategory = tab.dataset.category;
    renderBooks(document.getElementById("searchInput").value);
  }));

  document.getElementById("bookGrid").addEventListener("click", event => {
    const followButton = event.target.closest("[data-follow-author]");
    if (followButton) return toggleFollowAuthor(followButton.dataset.followAuthor, followButton.dataset.followName);

    const replyButton = event.target.closest("[data-reply-comment]");
    if (replyButton) {
      const commentId = replyButton.dataset.replyComment;
      if (openReplyCommentIds.has(commentId)) openReplyCommentIds.delete(commentId);
      else openReplyCommentIds.add(commentId);
      return renderBooks(document.getElementById("searchInput").value);
    }

    const likeButton = event.target.closest("[data-like-book]");
    if (likeButton) return toggleBookLike(likeButton.dataset.likeBook);

    const commentsButton = event.target.closest("[data-toggle-comments]");
    if (commentsButton) {
      const bookId = String(commentsButton.dataset.toggleComments);
      if (openCommentBookIds.has(bookId)) openCommentBookIds.delete(bookId);
      else openCommentBookIds.add(bookId);
      return renderBooks(document.getElementById("searchInput").value);
    }

    const saveButton = event.target.closest("[data-save-book]");
    if (saveButton) return toggleBookSavedState(saveButton.dataset.saveBook);

    const readButton = event.target.closest(".add-to-cart");
    if (!readButton) return;
    const book = getPublishedBooks().find(item => String(item.id) === String(readButton.dataset.id));
    if (book) showToast(`Opening "${book.title}"`);
  });
  document.getElementById("bookGrid").addEventListener("submit", event => {
    const form = event.target.closest("[data-comment-form]");
    if (!form) return;
    event.preventDefault();
    const commentValue = new FormData(form).get("comment");
    const comment = typeof commentValue === "string" ? commentValue.trim() : "";
    if (!comment) return;
    postBookComment(form.dataset.commentForm, comment, form.dataset.parentId || null);
  });

  document.getElementById("chatButton").addEventListener("click", openChat);
  document.getElementById("chatWebsiteLoginButton").addEventListener("click", () => openAuth("login"));
  document.getElementById("chatWebsiteSignupButton").addEventListener("click", () => openAuth("signup"));
  document.getElementById("chatLogoutButton").addEventListener("click", () => {
    localStorage.removeItem("dreamoraSession");
    updateProfile(null);
    updateTextEditingControl();
    updateNotificationCount();
    setChatSession(null);
    openAuth("login");
  });
  document.getElementById("newDirectChatButton").addEventListener("click", () => setChatCreateForm("directChatForm"));
  document.getElementById("newGroupChatButton").addEventListener("click", () => setChatCreateForm("groupChatForm"));
  document.getElementById("directChatForm").addEventListener("submit", event => {
    event.preventDefault();
    createDirectChat(document.getElementById("directChatHandle").value, event.currentTarget);
  });
  document.getElementById("groupChatForm").addEventListener("submit", event => {
    event.preventDefault();
    const identifiers = document.getElementById("groupChatHandles").value
      .split(",")
      .map(identifier => identifier.trim())
      .filter(Boolean);
    if (!identifiers.length) {
      setChatStatus("Add at least one other account to the group.");
      return;
    }
    createGroupChat(document.getElementById("groupChatName").value, identifiers, event.currentTarget);
  });
  document.getElementById("chatRoomList").addEventListener("click", event => {
    const button = event.target.closest("[data-chat-room]");
    if (!button) return;
    const room = chatRooms.find(item => item.id === button.dataset.chatRoom);
    if (room) openChatRoom(room);
  });
  document.getElementById("chatBackButton").addEventListener("click", () => {
    activeChatRoom = null;
    document.getElementById("chatAppPanel").classList.remove("has-active-chat");
    document.getElementById("chatActivePanel").hidden = true;
    document.getElementById("chatEmptyState").hidden = false;
    renderChatRooms();
  });
  document.getElementById("chatMessageForm").addEventListener("submit", sendChatMessage);
  window.addEventListener("storage", event => {
    if (event.key === localChatsKey && chatUser) loadChatRooms();
    if (event.key === "dreamoraSession" && document.getElementById("chatView").classList.contains("active")) {
      setChatSession(getCurrentAccount());
    }
  });

  document.getElementById("exploreButton").addEventListener("click", () => {
    document.querySelector(".catalog-section").scrollIntoView({ behavior: "smooth" });
  });
  document.getElementById("continueReading").addEventListener("click", () => showToast("Opening The Silent Map"));

  document.querySelectorAll(".writer-tools-tab").forEach(button => {
    button.addEventListener("click", () => selectWriterTool(button.dataset.writerTool));
  });
  document.querySelectorAll(".planner-tab").forEach(button => {
    button.addEventListener("click", () => {
      document.querySelectorAll(".planner-tab").forEach(tab => {
        const selected = tab === button;
        tab.classList.toggle("active", selected);
        tab.setAttribute("aria-selected", String(selected));
      });
      document.querySelectorAll(".planner-panel").forEach(panel => {
        panel.hidden = panel.dataset.plannerPanel !== button.dataset.plannerTab;
      });
    });
  });
  document.getElementById("movieBrainstorm").addEventListener("input", saveMoviePlanner);
  document.getElementById("moviePrompt").addEventListener("input", saveMoviePlanner);
  document.getElementById("movieStoryDraft").addEventListener("input", () => {
    saveMoviePlanner();
    updateMovieDraftControls();
  });
  document.getElementById("generateMovieStoryButton").addEventListener("click", generateMovieStory);
  document.getElementById("insertMovieStoryDraftButton").addEventListener("click", insertMovieStoryDraft);
  document.getElementById("movieStructure").addEventListener("change", () => {
    saveMoviePlanner();
    updateMovieStructureSummary();
  });
  document.getElementById("insertMovieStructure").addEventListener("click", insertMovieStructure);

  document.getElementById("writingArea").addEventListener("input", updateWordCount);
  document.getElementById("writingArea").addEventListener("input", event => {
    if (writingMode === "story") {
      saveStoryDrafts();
    } else {
      saveScriptDrafts();
      showCharacterSuggestions(event.currentTarget);
    }
  });
  document.getElementById("storyNotes").addEventListener("input", saveStoryNotes);
  document.getElementById("writingArea").addEventListener("keydown", handleScriptKeydown);
  document.getElementById("writingArea").addEventListener("compositionend", event => {
    if (writingMode === "script") showCharacterSuggestions(event.currentTarget);
  });
  document.getElementById("scriptLanguageToggle").addEventListener("click", () => {
    applyLanguage(currentLanguage === "km" ? "en" : "km");
    document.getElementById("scriptLanguageToggle").classList.toggle("active", currentLanguage === "km");
  });
  document.getElementById("importDocumentButton").addEventListener("click", () => {
    document.getElementById("importDocumentInput").click();
  });
  document.getElementById("importDocumentInput").addEventListener("change", event => {
    const [file] = event.target.files;
    if (file) importDocumentFile(file);
    event.target.value = "";
  });
  document.getElementById("addPhotoButton").addEventListener("click", () => {
    document.getElementById("addPhotoInput").click();
  });
  document.getElementById("addPhotoInput").addEventListener("change", event => {
    const files = Array.from(event.target.files || []);
    const images = sectionImages.get(currentSectionKey()) || [];
    const validFiles = files.filter(file => file.type.startsWith("image/"));
    validFiles.forEach(file => images.push({ file, url: URL.createObjectURL(file) }));
    if (images.length) sectionImages.set(currentSectionKey(), images);
    renderSectionImages();
    event.target.value = "";
    if (files.length !== validFiles.length) {
      showToast("Choose image files to add photos");
    } else if (validFiles.length === 1) {
      showToast("Photo added to this chapter");
    } else if (validFiles.length > 1) {
      showToast(`${validFiles.length} photos added to this chapter`);
    }
  });
  document.getElementById("imageAttachments").addEventListener("click", event => {
    const moveButton = event.target.closest("[data-move-image]");
    if (moveButton) {
      const figure = moveButton.closest(".image-attachment");
      moveSectionImage(Number(figure.dataset.imageIndex), Number(moveButton.dataset.moveImage));
      return;
    }
    const removeButton = event.target.closest("[data-remove-image]");
    if (!removeButton) return;
    const images = sectionImages.get(currentSectionKey()) || [];
    const [removed] = images.splice(Number(removeButton.dataset.removeImage), 1);
    if (removed) URL.revokeObjectURL(removed.url);
    if (images.length) sectionImages.set(currentSectionKey(), images);
    else sectionImages.delete(currentSectionKey());
    renderSectionImages();
    showToast("Photo removed");
  });
  document.getElementById("imageAttachments").addEventListener("dragstart", event => {
    const figure = event.target.closest(".image-attachment");
    if (!figure || event.target.closest("button") || !event.dataTransfer) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", figure.dataset.imageIndex);
    figure.classList.add("is-dragging");
  });
  document.getElementById("imageAttachments").addEventListener("dragover", event => {
    if (!event.target.closest(".image-attachment")) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
  });
  document.getElementById("imageAttachments").addEventListener("drop", event => {
    const targetFigure = event.target.closest(".image-attachment");
    if (!targetFigure || !event.dataTransfer) return;
    event.preventDefault();
    moveSectionImage(Number(event.dataTransfer.getData("text/plain")), Number(targetFigure.dataset.imageIndex));
  });
  document.getElementById("imageAttachments").addEventListener("dragend", event => {
    event.target.closest(".image-attachment")?.classList.remove("is-dragging");
  });
  window.addEventListener("beforeunload", clearSectionImages);
  document.getElementById("exportTextButton").addEventListener("click", () => exportDocument("txt"));
  document.getElementById("exportMarkdownButton").addEventListener("click", () => exportDocument("md"));
  document.getElementById("exportWordButton").addEventListener("click", exportWordDocument);
  document.getElementById("printDocumentButton").addEventListener("click", printDocument);
  document.getElementById("chapterTitleInput").addEventListener("input", event => {
    const activeChapter = document.querySelector(".chapter.active");
    if (activeChapter) activeChapter.querySelector("strong").textContent = event.target.value || sectionTitle(activeSection);
    if (writingMode === "story") saveStoryDrafts();
    else saveScriptDrafts();
  });

  document.querySelectorAll("[data-screenplay]").forEach(button => {
    button.addEventListener("click", () => insertScreenplayBlock(button.dataset.screenplay));
  });
  document.getElementById("newActButton").addEventListener("click", addWritingSection);

  document.getElementById("boldButton").addEventListener("click", () => {
    const area = document.getElementById("writingArea");
    area.setRangeText("**bold text**", area.selectionStart, area.selectionEnd, "select");
    area.focus();
  });
  document.getElementById("italicButton").addEventListener("click", () => {
    const area = document.getElementById("writingArea");
    area.setRangeText("*italic text*", area.selectionStart, area.selectionEnd, "select");
    area.focus();
  });
  document.getElementById("headingButton").addEventListener("click", () => {
    const area = document.getElementById("writingArea");
    area.setRangeText("\n## Heading\n", area.selectionStart, area.selectionEnd, "end");
    area.focus();
  });
  document.getElementById("quoteButton").addEventListener("click", () => {
    const area = document.getElementById("writingArea");
    area.setRangeText("\n> Quote\n", area.selectionStart, area.selectionEnd, "end");
    area.focus();
  });

  document.getElementById("addChapter").addEventListener("click", () => {
    addWritingSection();
  });

  document.getElementById("chapterList").addEventListener("click", event => {
    const chapter = event.target.closest(".chapter");
    if (!chapter) return;
    saveActiveSection();
    document.querySelectorAll(".chapter").forEach(item => item.classList.remove("active"));
    chapter.classList.add("active");
    activeSection = Number(chapter.dataset.chapter);
    document.getElementById("chapterTitleInput").value = chapter.querySelector("strong").textContent;
    document.getElementById("writingArea").value = sectionDrafts.get(`${writingMode}:${activeSection}`) || "";
    renderSectionImages();
    updateWordCount();
  });

  let saveTimer;
  document.querySelector(".writer-shell").addEventListener("input", () => {
    const status = document.getElementById("saveStatus");
    status.textContent = "Saving...";
    saveActiveSection();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(updateWordCount, 700);
  });

  updateWordCount();
});
document.addEventListener("keydown", (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s") {
    return;
  }

  event.preventDefault();

  const editorEl =
    document.querySelector("#scriptEditor, [contenteditable='true'], textarea");
  const content = editorEl
    ? ("value" in editorEl ? editorEl.value : editorEl.innerText)
    : "";

  try {
    localStorage.setItem("dreamora_script_backup", content);
    localStorage.setItem("dreamora_script_saved_at", new Date().toISOString());
  } catch (err) {
    console.error("localStorage save failed:", err);
  }

  const blob = new Blob(["\uFEFF" + content], {
    type: "text/plain;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "dreamora-script.txt";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);

  const statusEl = document.querySelector("#saveStatus, .save-status");
  if (statusEl) {
    statusEl.textContent = "Saved (backup downloaded)";
  }
});

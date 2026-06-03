(() => {
  const SESSION_KEY = 'current_user_v1';

  function getCurrentUser() {
    // SESSION_KEY me token stored hota hai: "Bearer <username>"
    const token = localStorage.getItem(SESSION_KEY);
    if (!token) return null;

    const parts = String(token).trim().split(' ');
    if (parts.length === 2 && parts[0].toLowerCase() === 'bearer') {
      return parts[1];
    }
    // backward compatibility: if only username stored
    return parts.length === 1 ? parts[0] : null;
  }


  function logout() {
    localStorage.removeItem(SESSION_KEY);
  }


  function requireLogin() {
    const u = getCurrentUser();
    if (!u) {
      window.location.href = './auth.html';
      return null;
    }
    return u;
  }

  function userStorageKey(username) {
    return `uploaded_documents_user_${encodeURIComponent(username)}_v1`;
  }

  function setCurrentUser(username) {
    localStorage.setItem(SESSION_KEY, username);
  }

  window.__authSession = {
    getCurrentUser,
    requireLogin,
    userStorageKey,
    setCurrentUser,
    logout,
  };

})();


'use strict';

const PortalLogin = (() => {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  function identifier(name) {
    const value = String(name).trim().toLowerCase();
    return /^[a-z][a-z0-9-]{1,39}$/.test(value) ? value + '@eat-portal.example.com' : null;
  }
  function password(code) {
    const value = String(code).replace(/[ -]/g, '').toUpperCase();
    return value.length === 20 && [...value].every(c => alphabet.includes(c)) ? 'Eat!' + value : null;
  }
  return Object.freeze({ alphabet, identifier, password });
})();
if (typeof module !== 'undefined') module.exports = PortalLogin;

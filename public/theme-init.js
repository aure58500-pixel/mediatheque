// Applique le thème avant le premier rendu pour éviter tout flash.
// Fichier séparé (et non script en ligne) : la politique de sécurité du
// contenu (CSP) de Firebase Hosting n’autorise que les scripts du site.
;(function () {
  try {
    var raw = localStorage.getItem('portee:settings')
    var theme = raw ? JSON.parse(raw).theme : 'system'
    var dark = theme === 'dark' || (theme !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches)
    var root = document.documentElement
    root.classList.toggle('dark', dark)
    root.style.colorScheme = dark ? 'dark' : 'light'
    var meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', dark ? '#000000' : '#ffffff')
  } catch {
    // Stockage indisponible (navigation privée stricte) : thème clair par défaut.
  }
})()

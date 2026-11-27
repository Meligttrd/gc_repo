#!/bin/bash
# Lance la caisse sur ce Mac : double-cliquez sur ce fichier
# (la première fois : clic droit > Ouvrir, pour passer la protection de macOS).
# Laissez la fenêtre ouverte pendant l'utilisation ; fermez-la pour arrêter la caisse.
cd "$(dirname "$0")" || exit 1

SUPABASE_URL="https://fcaxhpzrlrjtremprita.supabase.co"
API_KEYS_PAGE="https://supabase.com/dashboard/project/fcaxhpzrlrjtremprita/settings/api-keys"

pause_and_exit() {
  echo
  read -r -p "Appuyez sur Entrée pour fermer..."
  exit 1
}

echo
echo "=== Caisse GC ==="
echo

# 1. Node.js 20.9 ou plus récent (requis par Next.js)
node_ok() {
  command -v node >/dev/null 2>&1 &&
    node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>20||(a===20&&b>=9)?0:1)"
}
if ! node_ok; then
  echo "Installation de Node.js..."
  if command -v brew >/dev/null 2>&1; then
    brew install node
  else
    PKG=$(curl -fsSL https://nodejs.org/dist/latest-v22.x/ | grep -oE 'node-v22\.[0-9]+\.[0-9]+\.pkg' | head -1)
    if [ -n "$PKG" ] && curl -fL -o "/tmp/$PKG" "https://nodejs.org/dist/latest-v22.x/$PKG"; then
      echo "Votre mot de passe Mac est demandé pour installer Node.js :"
      sudo installer -pkg "/tmp/$PKG" -target /
    fi
  fi
  export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
  if ! node_ok; then
    echo "Impossible d'installer Node.js automatiquement."
    echo "Installez la version LTS depuis https://nodejs.org puis relancez ce fichier."
    open https://nodejs.org 2>/dev/null
    pause_and_exit
  fi
fi

# 2. Dernière version du code, si le dossier a été cloné avec Git
if [ -d .git ] && xcode-select -p >/dev/null 2>&1; then
  echo "Recherche de mises à jour..."
  git pull --ff-only --quiet || echo "(mise à jour impossible, la version actuelle est utilisée)"
fi

# 3. Connexion à Supabase (une seule fois) : seule la clé publique est demandée
if [ ! -f .env.local ]; then
  echo "Première utilisation : il faut la clé publique de votre projet Supabase."
  echo "La page Supabase va s'ouvrir : copiez la clé « Publishable key » (elle commence par sb_publishable_)."
  open "$API_KEYS_PAGE" 2>/dev/null
  echo
  while true; do
    read -r -p "Collez la clé ici puis appuyez sur Entrée : " KEY
    KEY=$(echo "$KEY" | tr -d '[:space:]')
    case "$KEY" in
      sb_publishable_*) break ;;
      *) echo "Cette clé ne commence pas par sb_publishable_. N'utilisez jamais la clé secrète ici." ;;
    esac
  done
  printf 'NEXT_PUBLIC_SUPABASE_URL=%s\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=%s\n' "$SUPABASE_URL" "$KEY" > .env.local
  echo "Clé enregistrée dans .env.local (ce fichier reste sur votre Mac)."
fi

# 4. Dépendances : à la première fois et après chaque mise à jour
if [ ! -d node_modules ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  echo "Installation des dépendances (quelques minutes la première fois)..."
  npm install --no-fund --no-audit || pause_and_exit
fi

# 5. Lancement et ouverture du navigateur
echo
echo "La caisse s'ouvre dans votre navigateur : http://localhost:3000"
echo "Laissez cette fenêtre ouverte. Fermez-la (ou Ctrl+C) pour arrêter la caisse."
echo
(sleep 8; open http://localhost:3000 2>/dev/null || xdg-open http://localhost:3000 >/dev/null 2>&1) &
npm run dev

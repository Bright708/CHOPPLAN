// Fails the build if a Supabase secret key ended up in the files we ship.
// The browser only ever needs the publishable (anon) key. Runs after `vite build`.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const DIST = 'dist'
// A real secret key is sb_secret_ plus a long random part. supabase-js itself contains the bare
// prefix (it checks key types), so the bare word alone is not a leak.
const BANNED = [/sb_secret_[A-Za-z0-9_-]{16,}/, /service_role/]

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })
}

const found = []
for (const file of files(DIST)) {
  if (!/\.(js|mjs|html|css|json|webmanifest|map|txt)$/.test(file)) continue
  const text = readFileSync(file, 'utf8')
  for (const re of BANNED) if (re.test(text)) found.push(`${file}: ${re.source}`)
}

// The anon key is a JWT whose payload says "role":"anon"; a service-role JWT would say otherwise.
for (const file of files(DIST).filter((f) => f.endsWith('.js'))) {
  for (const jwt of readFileSync(file, 'utf8').match(/eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/g) ?? []) {
    try {
      const role = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).role
      if (role !== 'anon') found.push(`${file}: a JWT with role "${role}"`)
    } catch {
      // not a JWT
    }
  }
}

if (found.length) {
  console.error('Secret key found in the build. Do not deploy:\n  ' + found.join('\n  '))
  process.exit(1)
}
console.log('Bundle check: no secret keys in dist/.')

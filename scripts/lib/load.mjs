// Load with `node --import ./scripts/lib/load.mjs <script>`.
import { register } from 'node:module'

register('./ts-resolve.mjs', import.meta.url)

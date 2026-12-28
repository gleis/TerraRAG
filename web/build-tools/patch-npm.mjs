// npm 12.2.2 / pacote 22 still use the tar 7 stream API. Adapt callers
// to patched tar 8 without weakening its archive validation or path checks.
// Fail closed if the pinned upstream source changes.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
const root = process.argv[2] ?? '/opt/npm'
const patches = [
  {
    "file": "node_modules/pacote/lib/fetcher.js",
    "before": "  #extract (dest, tarball) {\n    const extractor = tar.x(this.#tarxOptions({ cwd: dest }))\n    const p = new Promise((resolve, reject) => {\n      extractor.on('end', () => {\n        resolve({\n          resolved: this.resolved,\n          integrity: this.integrity && String(this.integrity),\n          from: this.from,\n        })\n      })\n\n      extractor.on('error', er => {\n        log.warn('tar', er.message)\n        log.silly('tar', er)\n        reject(er)\n      })\n\n      tarball.on('error', er => reject(er))\n    })\n\n    tarball.pipe(extractor)\n    return p\n  }\n\n",
    "after": "  async #extract (dest, tarball) {\n    try {\n      await tar.extract({ ...this.#tarxOptions({ cwd: dest }), input: tarball })\n      return {\n        resolved: this.resolved,\n        integrity: this.integrity && String(this.integrity),\n        from: this.from,\n      }\n    } catch (er) {\n      log.warn('tar', er.message)\n      log.silly('tar', er)\n      throw er\n    }\n  }\n\n"
  },
  {
    "file": "node_modules/pacote/lib/dir.js",
    "before": "const source = tar.c(options, files)",
    "after": "const source = require('node:stream').Readable.fromWeb(tar.create(options, files))"
  },
  {
    "file": "lib/utils/tar.js",
    "before": "const stream = tar.t({",
    "after": "await tar.list({\n    input: tarball,"
  },
  {
    "file": "lib/utils/tar.js",
    "before": "  stream.end(tarball)\n",
    "after": ""
  },
  {
    "file": "node_modules/libnpmdiff/lib/untar.js",
    "before": "const untar = ({ files, refs }, { filterFiles, item, prefix }) => {\n  tar.list({\n    filter: (path, entry) => {\n      const fileMatch = () =>\n        (!filterFiles.length ||\n          filterFiles.some(f => {\n            const pattern = normalizeMatch(f)\n            return minimatch(\n              normalizeMatch(path),\n              `{package/,}${pattern}`,\n              { matchBase: pattern.startsWith('*') }\n            )\n          }))\n\n      // expands usage of simple path filters, e.g: lib or src/\n      const folderMatch = () =>\n        filterFiles.some(f =>\n          normalizeMatch(path).startsWith(normalizeMatch(f)) ||\n          normalizeMatch(path).startsWith(`package/${normalizeMatch(f)}`))\n\n      if (\n        entry.type === 'File' &&\n        (fileMatch() || folderMatch())\n      ) {\n        const key = path.replace(/^[^/]+\\/?/, '')\n        files.add(key)\n\n        // should skip reading file when using --name-only option\n        let content\n        try {\n          content = entry.concat()\n        } catch (e) {\n          /* istanbul ignore next */\n          throw Object.assign(\n            new Error('failed to read files'),\n            { code: 'EDIFFUNTAR' }\n          )\n        }\n\n        refs.set(`${prefix}${key}`, {\n          content,\n          mode: `100${entry.mode.toString(8)}`,\n        })\n        return true\n      }\n    },\n  })\n    .on('error', /* istanbul ignore next */ e => {\n      throw e\n    })\n    .end(item)\n}\n\n",
    "after": "const untar = async ({ files, refs }, { filterFiles, item, prefix }) => {\n  await tar.list({\n    input: item,\n    strict: true,\n    filter: (path, entry) => entry.type === 'File' && (\n      !filterFiles.length || filterFiles.some(f => {\n        const name = normalizeMatch(path)\n        const pattern = normalizeMatch(f)\n        return minimatch(name, `{package/,}${pattern}`, { matchBase: pattern.startsWith('*') }) ||\n          name.startsWith(pattern) || name.startsWith(`package/${pattern}`)\n      })\n    ),\n    async onEntry (entry) {\n      const key = entry.path.replace(/^[^/]+\\/?/, '')\n      const content = Buffer.from(await entry.arrayBuffer())\n      files.add(key)\n      refs.set(`${prefix}${key}`, { content, mode: `100${entry.mode.toString(8)}` })\n    },\n  })\n}\n\n"
  },
  {
    "file": "node_modules/libnpmdiff/lib/untar.js",
    "before": "    untar({",
    "after": "    await untar({"
  },
  {
    "file": "node_modules/libnpmdiff/lib/tarball.js",
    "before": "tar.c(tarCreateOptions(manifest), files).concat()",
    "after": "new Response(tar.create(tarCreateOptions(manifest), files)).arrayBuffer().then(data => Buffer.from(data))"
  },
  {
    "file": "lib/commands/stage/download.js",
    "before": "    const stream = tar.t({\n      onentry (entry) {\n        if (entry.path === 'package/package.json') {\n          const chunks = []\n          entry.on('data', c => chunks.push(c))\n          entry.on('end', () => {\n            manifestJson = JSON.parse(Buffer.concat(chunks).toString())\n          })\n        } else {\n          entry.resume()\n        }\n      },\n    })\n    // node-tar uses Minipass which processes synchronously on .end()\n    stream.end(tarballData)\n",
    "after": "    await tar.list({\n      input: tarballData,\n      async onEntry (entry) {\n        if (entry.path === 'package/package.json') {\n          manifestJson = JSON.parse(await entry.text())\n        }\n      },\n    })\n"
  }
]
for (const { file, before, after } of patches) {
  const target = path.join(root, file)
  const source = readFileSync(target, 'utf8')
  assert.equal(source.split(before).length - 1, 1, `Unexpected pinned npm source: ${file}`)
  writeFileSync(target, source.replace(before, after))
}

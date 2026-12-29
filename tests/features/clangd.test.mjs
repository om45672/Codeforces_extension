import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { dataDir } from './helpers.mjs';

// A folder whose name has to be written in another way in a URI.
const temp = path.join(dataDir, 'Zoë’s temp #1');
fs.mkdirSync(temp);
Object.assign(process.env, { TMPDIR: temp, TEMP: temp, TMP: temp });

const { clangdService, flagsForVersion, uriTail } = await import('../../native-host/lsp.js');
const { compilerEnv, headerFlags, llvmFolders } = await import('../../native-host/llvm.js');
after(() => clangdService.shutdown());

test('the same file is recognised in every spelling of its URI', () => {
  const mine = uriTail('file:///C:/Users/JANEDO~1/AppData/Local/Temp/cfse-clangd-aB3/main.cpp');
  for (const other of ['file:///c%3A/Users/JANEDO~1/AppData/Local/Temp/cfse-clangd-aB3/main.cpp', 'file:///c:/Users/Jane%20Doe/AppData/Local/Temp/cfse-clangd-aB3/main.cpp', 'file:///C:%5CUsers%5CTemp%5Ccfse-clangd-aB3%5Cmain.cpp']) {
    assert.equal(uriTail(other), mine, other);
  }
  assert.notEqual(uriTail('file:///C:/Users/JANEDO~1/AppData/Local/Temp/cfse-clangd-xY9/main.cpp'), mine);
  assert.equal(uriTail('file:///a%zz/main.cpp'), 'a%zz/main.cpp');
});

test('an older clangd gets the names of standards it knows', () => {
  assert.deepEqual(flagsForVersion('c++23', 'Homebrew clangd version 21.1.0'), ['-std=c++23']);
  assert.deepEqual(flagsForVersion('c++23', ''), ['-std=c++23']);
  assert.equal(flagsForVersion('c++23', 'Ubuntu clangd version 14.0.0-1ubuntu1.1')[0], '-std=c++2b');
  assert.equal(flagsForVersion('gnu++20', 'clangd version 15.0.7')[0], '-std=gnu++20');
});

const answer = (target, dirs) => `Using built-in specs.\nTarget: ${target}\nThread model: posix\nignoring duplicate directory "x"\n#include "..." search starts here:\n#include <...> search starts here:\n${dirs.map((dir) => ` ${dir}\n`).join('')}End of search list.\n`;

test('the headers of GCC, on Windows with the C library of MinGW', () => {
  const linux = ['/usr/include/c++/14', '/usr/include/x86_64-linux-gnu/c++/14', '/usr/include/c++/14/backward', '/usr/lib/gcc/x86_64-linux-gnu/14/include', '/usr/local/include', '/usr/include/x86_64-linux-gnu', '/usr/include'];
  assert.deepEqual(headerFlags(answer('x86_64-linux-gnu', linux), 'linux'), ['-nostdinc++', ...linux.slice(0, 3).flatMap((dir) => ['-isystem', dir])]);

  const root = 'C:/my gcc/mingw64/bin/../lib/gcc/x86_64-w64-mingw32/14.2.0';
  const windows = [`${root}/../../../../include/c++/14.2.0`, `${root}/../../../../include/c++/14.2.0/x86_64-w64-mingw32`, `${root}/../../../../include/c++/14.2.0/backward`, `${root}/include`, `${root}/../../../../include`, `${root}/include-fixed`, `${root}/../../../../x86_64-w64-mingw32/include`];
  assert.deepEqual(headerFlags(answer('x86_64-w64-mingw32', windows).replaceAll('\n', '\r\n'), 'win32'), [
    '--target=x86_64-w64-windows-gnu', '-nostdinc++',
    '-isystem', 'C:\\my gcc\\mingw64\\include\\c++\\14.2.0', '-isystem', 'C:\\my gcc\\mingw64\\include\\c++\\14.2.0\\x86_64-w64-mingw32', '-isystem', 'C:\\my gcc\\mingw64\\include\\c++\\14.2.0\\backward',
    '-idirafter', 'C:\\my gcc\\mingw64\\include', '-idirafter', 'C:\\my gcc\\mingw64\\x86_64-w64-mingw32\\include',
  ]);
  const defines = (version) => headerFlags(answer('x86_64-w64-mingw32', [`C:/m/include/c++/${version}`]), 'win32').filter((flag) => flag.startsWith('-D'));
  assert.deepEqual([defines('8.1.0'), defines('14.2.0')], [['-D_GLIBCXX_FILESYSTEM'], []]);
  assert.deepEqual(headerFlags(answer('x86_64-pc-windows-msvc', ['C:/VC/include/c++/x']), 'win32'), [], 'Visual Studio is what clangd expects anyway');
  assert.deepEqual(headerFlags('g++: error', 'linux'), []);
});

test('where LLVM may be', () => {
  const folders = {
    '/usr/lib': ['llvm-9', 'llvm-19', 'llvm-18', 'python3'],
    'C:\\Users\\me\\AppData\\Roaming\\Code\\User\\globalStorage\\llvm-vs-code-extensions.vscode-clangd\\install': ['19.1.2'],
    'C:\\Users\\me\\AppData\\Roaming\\Code\\User\\globalStorage\\llvm-vs-code-extensions.vscode-clangd\\install\\19.1.2': ['clangd_19.1.2'],
  };
  const list = (dir) => folders[dir] || [];
  assert.deepEqual(llvmFolders({ platform: 'linux', env: {}, home: '/home/me', list }).filter((dir) => dir.startsWith('/usr/lib/')), ['/usr/lib/llvm-19/bin', '/usr/lib/llvm-18/bin', '/usr/lib/llvm-9/bin']);
  const windows = llvmFolders({ platform: 'win32', env: { ProgramFiles: 'D:\\Programs' }, home: 'C:\\Users\\me', list });
  assert.equal(windows[0], 'D:\\Programs\\LLVM\\bin');
  assert.ok(windows.includes('C:\\msys64\\ucrt64\\bin'));
  assert.match(windows.at(-1), /clangd_19\.1\.2\\bin$/);
  assert.deepEqual(compilerEnv('/opt/gcc/bin/g++', { Path: '/usr/bin' }), { Path: ['/opt/gcc/bin', '/usr/bin'].join(path.delimiter), LC_ALL: 'C' });
});

const skip = clangdService.clangdPath ? false : 'clangd is not installed here';

test('clangd finds all headers of C++ and C, and completes', { skip }, async () => {
  const errors = async (code, language) => (await clangdService.lint({ code, language })).diagnostics.filter((d) => d.severity === 'error').map((d) => [d.line, d.message]);
  // The same headers both times: after a change of them they are all read again, which takes long.
  const headers = '#include <bits/stdc++.h>\n#include <ext/pb_ds/assoc_container.hpp>\n';
  const broken = await errors(`${headers}int main() { std::vector<int> v; return nothing + v.size(); }\n`, 'cpp');
  assert.equal(broken.length, 1, JSON.stringify(broken));
  assert.equal(broken[0][0], 3);
  const { items } = await clangdService.complete({ code: `${headers}int main() { std::vector<int> v; v.pus }\n`, line: 2, character: 38 });
  assert.ok(items.some((i) => i.matchText === 'push_back'), JSON.stringify(items));
  const c = await errors('#include <stdio.h>\n#include <math.h>\nint main(void) { return nothing + (int)sqrt(2); }\n', 'c');
  assert.equal(c.length, 1, JSON.stringify(c));
  clangdService.shutdown();
  assert.deepEqual(fs.readdirSync(temp).filter((name) => name.startsWith('cfse-clangd-')), []);
});

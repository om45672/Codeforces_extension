# pb_ds from GCC 13.2

`ext/` holds unchanged files of libstdc++ (`libstdc++-v3/include/ext` of the release GCC 13.2.0, https://gcc.gnu.org): the ordered set and the other
policy-based data structures that Codeforces and AtCoder have, and the header `typelist.h` they need. Only the files that the public headers include are here.

They are licensed under the GPL, version 3 or later (`COPYING3`), with the GCC Runtime Library Exception (`COPYING.RUNTIME`).
`compiler.mjs` puts them into the compiler of the extension.

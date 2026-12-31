// What GCC's pb_ds expects from the configuration of libstdc++, for use with libc++.
#pragma once
#include <cstddef>
#include <version>
#define _GLIBCXX_BEGIN_NAMESPACE_VERSION
#define _GLIBCXX_END_NAMESPACE_VERSION
#define _GLIBCXX_VISIBILITY(V)
#define _GLIBCXX_THROW_OR_ABORT(_EXC) (throw(_EXC))
#define _GLIBCXX_NODISCARD
#define _GLIBCXX_STD_C std
#define _GLIBCXX_DEBUG_ASSERT(C)
#define _GLIBCXX_DEBUG_ONLY(S)
#define _GLIBCXX_DEBUG_VERIFY_AT(...)
#ifndef __N
#define __N(msg) msg
#endif
#ifndef __try
#define __try try
#define __catch(X) catch (X)
#define __throw_exception_again throw
#endif

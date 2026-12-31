// Says which exception nobody caught, as programs do elsewhere. In WebAssembly it would leave the program without a word.
#include <cstdio>
#include <cstdlib>
#include <cxxabi.h>
#include <exception>
#include <typeinfo>

extern "C" int __real___main_void();

static void report(const char *what) {
  const std::type_info *type = abi::__cxa_current_exception_type();
  int status = -1;
  char *name = type ? abi::__cxa_demangle(type->name(), nullptr, nullptr, &status) : nullptr;
  std::fprintf(stderr, "libc++abi: terminating due to uncaught exception of type %s%s%s\n", name ? name : type ? type->name() : "unknown", what ? ": " : "", what ? what : "");
  std::abort();
}

extern "C" int __wrap___main_void() {
  try {
    return __real___main_void();
  } catch (const std::exception &e) {
    report(e.what());
  } catch (...) {
    report(nullptr);
  }
  return 1;
}

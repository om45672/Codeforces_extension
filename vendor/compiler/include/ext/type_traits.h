// For pb_ds, see bits/c++config.h.
#pragma once
namespace __gnu_cxx {
template <bool C, typename T, typename F> struct __conditional_type { typedef T __type; };
template <typename T, typename F> struct __conditional_type<false, T, F> { typedef F __type; };
}

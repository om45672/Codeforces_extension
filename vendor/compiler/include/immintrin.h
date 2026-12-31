// Many templates include this next to `#pragma GCC target("avx2,bmi,popcnt")` and never use a vector. For those it is enough:
// the pragma does nothing here, and the few functions below work on plain numbers. Programs with vectors have to be run by the judge.
#pragma once
#include <stdint.h>
#include <time.h>

static inline unsigned long long __rdtsc(void) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  return t.tv_sec * 3000000000ull + t.tv_nsec * 3ull;
}
#define _rdtsc __rdtsc
static inline void _mm_pause(void) {}
static inline int _mm_popcnt_u32(unsigned x) { return __builtin_popcount(x); }
static inline long long _mm_popcnt_u64(unsigned long long x) { return __builtin_popcountll(x); }
static inline unsigned _lzcnt_u32(unsigned x) { return x ? __builtin_clz(x) : 32; }
static inline unsigned long long _lzcnt_u64(unsigned long long x) { return x ? __builtin_clzll(x) : 64; }
static inline unsigned _tzcnt_u32(unsigned x) { return x ? __builtin_ctz(x) : 32; }
static inline unsigned long long _tzcnt_u64(unsigned long long x) { return x ? __builtin_ctzll(x) : 64; }
static inline unsigned _blsr_u32(unsigned x) { return x & (x - 1); }
static inline unsigned long long _blsr_u64(unsigned long long x) { return x & (x - 1); }
static inline unsigned char _addcarry_u64(unsigned char c, unsigned long long a, unsigned long long b, unsigned long long *out) {
  unsigned __int128 sum = (unsigned __int128)a + b + c;
  *out = (unsigned long long)sum;
  return (unsigned char)(sum >> 64);
}

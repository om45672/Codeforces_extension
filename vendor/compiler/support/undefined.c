/* Reports of -fsanitize=undefined, with the words of LLVM's own library, which does not exist for WebAssembly. */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct { const char *file; uint32_t line, column; } Place;
typedef struct { uint16_t kind, info; char name[1]; } Type;
typedef uintptr_t Value;

static int bits(const Type *t) { return t->kind == 0 ? 1 << (t->info >> 1) : t->info; }
static int is_signed(const Type *t) { return t->kind == 0 && (t->info & 1); }

static __int128 integer(const Type *t, Value v) {
  int n = bits(t);
  if (n <= 32) return is_signed(t) ? (int32_t)(v << (32 - n)) >> (32 - n) : (uint32_t)v;
  if (n == 64) return is_signed(t) ? (__int128) * (int64_t *)v : (__int128) * (uint64_t *)v;
  return *(__int128 *)v;
}

static const char *text(const Type *t, Value v) {
  static char buffers[4][64];
  static int turn;
  char *out = buffers[turn++ % 4];
  if (t->kind == 1) {
    float f;
    memcpy(&f, &v, sizeof f);
    snprintf(out, 64, "%g", t->info == 32 ? (double)f : t->info == 64 ? *(double *)v : (double)*(long double *)v);
    return out;
  }
  if (t->kind != 0) return "<unknown>";
  __int128 n = integer(t, v);
  int negative = n < 0;
  unsigned __int128 rest = negative ? -(unsigned __int128)n : (unsigned __int128)n;
  char digits[48];
  int length = 0;
  do digits[length++] = '0' + (int)(rest % 10);
  while (rest /= 10);
  char *p = out;
  if (negative) *p++ = '-';
  while (length) *p++ = digits[--length];
  *p = 0;
  return out;
}

static void begin(const Place *at) {
  fflush(stdout);
  if (at->file) fprintf(stderr, "%s:%u:%u: runtime error: ", at->file, at->line, at->column);
  else fprintf(stderr, "<unknown>: runtime error: ");
}

#define STOP(place, ...) do { begin(place); fprintf(stderr, __VA_ARGS__); fputc('\n', stderr); abort(); } while (0)

typedef struct { Place at; const Type *type; } Typed;

static void overflow(const Typed *d, Value a, const char *op, Value b) {
  STOP(&d->at, "%s integer overflow: %s %s %s cannot be represented in type %s", is_signed(d->type) ? "signed" : "unsigned", text(d->type, a), op, text(d->type, b), d->type->name);
}
void __ubsan_handle_add_overflow_abort(const Typed *d, Value a, Value b) { overflow(d, a, "+", b); }
void __ubsan_handle_sub_overflow_abort(const Typed *d, Value a, Value b) { overflow(d, a, "-", b); }
void __ubsan_handle_mul_overflow_abort(const Typed *d, Value a, Value b) { overflow(d, a, "*", b); }
void __ubsan_handle_negate_overflow_abort(const Typed *d, Value a) { STOP(&d->at, "negation of %s cannot be represented in type %s", text(d->type, a), d->type->name); }
void __ubsan_handle_divrem_overflow_abort(const Typed *d, Value a, Value b) {
  if (d->type->kind == 0 && integer(d->type, b) == -1) STOP(&d->at, "division of %s by -1 cannot be represented in type %s", text(d->type, a), d->type->name);
  STOP(&d->at, "division by zero");
}

typedef struct { Place at; const Type *left, *right; } TwoTypes;
void __ubsan_handle_shift_out_of_bounds_abort(const TwoTypes *d, Value a, Value b) {
  if (is_signed(d->right) && integer(d->right, b) < 0) STOP(&d->at, "shift exponent %s is negative", text(d->right, b));
  if (integer(d->right, b) >= bits(d->left)) STOP(&d->at, "shift exponent %s is too large for %d-bit type %s", text(d->right, b), bits(d->left), d->left->name);
  if (is_signed(d->left) && integer(d->left, a) < 0) STOP(&d->at, "left shift of negative value %s", text(d->left, a));
  STOP(&d->at, "left shift of %s by %s places cannot be represented in type %s", text(d->left, a), text(d->right, b), d->left->name);
}
void __ubsan_handle_out_of_bounds_abort(const TwoTypes *d, Value index) { STOP(&d->at, "index %s out of bounds for type %s", text(d->right, index), d->left->name); }

typedef struct { Place at; const Type *type; unsigned char alignment, kind; } Mismatch;
void __ubsan_handle_type_mismatch_v1_abort(const Mismatch *d, Value pointer) {
  if (!pointer) STOP(&d->at, "access through null pointer of type %s", d->type->name);
  STOP(&d->at, "misaligned address %p for type %s", (void *)pointer, d->type->name);
}
void __ubsan_handle_load_invalid_value_abort(const Typed *d, Value v) { STOP(&d->at, "load of value %s, which is not a valid value for type %s", text(d->type, v), d->type->name); }
void __ubsan_handle_builtin_unreachable(const Place *at) { STOP(at, "execution reached an unreachable program point"); }
void __ubsan_handle_missing_return(const Place *at) { STOP(at, "execution reached the end of a value-returning function without returning a value"); }
void __ubsan_handle_vla_bound_not_positive_abort(const Typed *d, Value v) { STOP(&d->at, "variable length array bound evaluates to non-positive value %s", text(d->type, v)); }
void __ubsan_handle_float_cast_overflow_abort(const TwoTypes *d, Value v) { STOP(&d->at, "%s is outside the range of representable values of type %s", text(d->left, v), d->right->name); }
typedef struct { Place at; unsigned char kind; } Builtin;
void __ubsan_handle_invalid_builtin_abort(const Builtin *d) { STOP(&d->at, "passing zero to %s, which is not a valid argument", d->kind ? "clz()" : "ctz()"); }
void __ubsan_handle_pointer_overflow_abort(const Place *at, Value base, Value result) {
  if (!base) STOP(at, "applying an offset to a null pointer");
  STOP(at, "pointer index expression with base %p overflowed to %p", (void *)base, (void *)result);
}
void __ubsan_handle_nonnull_return_v1_abort(const void *d, const Place *at) { (void)d; STOP(at, "null pointer returned from function declared to never return null"); }

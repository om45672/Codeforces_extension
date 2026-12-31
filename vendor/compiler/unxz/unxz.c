/*
 * What unpacks the compiler in the browser: XZ Embedded, for files that are unpacked in one go. The page writes the packed
 * bytes to room(packed + unpacked), calls unxz() and finds the result behind them. The files next to this one are unchanged.
 */
#include "xz_crc32.c"
#include "xz_dec_stream.c"
#include "xz_dec_lzma2.c"

/* Each file gets an instance of its own, so nothing is ever given back. */
extern unsigned char __heap_base;
static size_t used;

void *malloc(size_t size)
{
	size_t at = used ? used : (size_t)&__heap_base;
	size_t have = __builtin_wasm_memory_size(0) << 16;

	at = (at + 15) & ~(size_t)15;
	if (at + size > have && __builtin_wasm_memory_grow(0, (at + size - have + 65535) >> 16) == (size_t)-1)
		return NULL;
	used = at + size;
	return (void *)at;
}

void free(void *ptr) { (void)ptr; }

int memcmp(const void *a, const void *b, size_t size)
{
	const unsigned char *x = a, *y = b;

	for (; size; size--, x++, y++)
		if (*x != *y)
			return *x - *y;
	return 0;
}

__attribute__((export_name("room"))) unsigned char *room(size_t size) { return malloc(size); }

/* Returns how many bytes came out, or 0 when the file is broken. */
__attribute__((export_name("unxz"))) size_t unxz(const unsigned char *in, size_t in_size, unsigned char *out, size_t out_size)
{
	struct xz_buf b = { .in = in, .in_size = in_size, .out = out, .out_size = out_size };
	struct xz_dec *s;

	xz_crc32_init();
	s = xz_dec_init(XZ_SINGLE, 0);
	return s && xz_dec_run(s, &b) == XZ_STREAM_END ? b.out_pos : 0;
}

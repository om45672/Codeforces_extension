// Prints one random input. The seed decides
// which one, so every test can be repeated.
#include <bits/stdc++.h>
using namespace std;

int main(int argc, char** argv) {
    mt19937 rng(argc > 1 ? stoul(argv[1]) : 1);
    auto random = [&](int low, int high) {
        return uniform_int_distribution(low, high)(rng);
    };

    int n = random(1, 7);
    int k = random(1, n);
    cout << 1 << '\n' << n << ' ' << k << '\n';
    for (int i = 0; i < n; i++) {
        cout << random(-3, 9) << " \n"[i == n - 1];
    }
}

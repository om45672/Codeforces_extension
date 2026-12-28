#include <bits/stdc++.h>
using namespace std;

// Tries every stretch of at least k sections.
void solve() {
    int n, k;
    cin >> n >> k;
    vector<int> a(n);
    for (int& x : a) cin >> x;

    long long best = LLONG_MIN;
    for (int from = 0; from < n; from++) {
        long long sum = 0;
        for (int to = from; to < n; to++) {
            sum += a[to];
            if (to - from + 1 >= k) best = max(best, sum);
        }
    }
    cout << best << '\n';
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    int t;
    cin >> t;
    while (t--) solve();
}

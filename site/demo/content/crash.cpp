#include <bits/stdc++.h>
using namespace std;

using ll = long long;

void solve() {
    int n, k;
    cin >> n >> k;

    // pre[i]: the views of sections 1 to i together
    vector<ll> pre(n + 1);
    for (int i = 1; i <= n; i++) {
        cin >> pre[i];
        pre[i] += pre[i - 1];
    }

    ll low = 0;
    ll best = LLONG_MIN;
    for (unsigned i = 1; i < pre.size(); i++) {
        low = min(low, pre[i - k]);
        best = max(best, pre[i] - low);
    }
    cout << best << '\n';
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    int t;
    cin >> t;
    while (t--) {
        solve();
    }
    return 0;
}

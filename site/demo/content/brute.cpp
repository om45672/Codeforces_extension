#include <bits/stdc++.h>
using namespace std;

// Slow but surely right: sorts them all and takes the last one.
int main() {
    int n;
    cin >> n;

    vector<int> a(n);
    for (int i = 0; i < n; i++) cin >> a[i];

    sort(a.begin(), a.end());
    cout << a.back() << '\n';
}

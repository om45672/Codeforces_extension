#include <bits/stdc++.h>
using namespace std;

int main() {
    int low = 1, high = 100;
    while (low <= high) {
        int guess = (low + high) / 2;
        cout << "? " << guess << endl;

        string answer;
        if (!(cin >> answer)) return 0;
        if (answer == "yes") {
            cout << "! " << guess << endl;
            return 0;
        }
        if (answer == "higher") low = guess + 1;
        if (answer == "lower") high = guess - 1;
    }
}

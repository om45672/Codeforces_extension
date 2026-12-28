#include <bits/stdc++.h>
using namespace std;

int main() {
    int low = 1, high = 100;
    while (low <= high) {
        int floor = (low + high) / 2;
        cout << "? " << floor << endl;

        string answer;
        if (!(cin >> answer)) return 0;
        if (answer == "here") {
            cout << "! " << floor << endl;
            return 0;
        }
        if (answer == "up") low = floor + 1;
        if (answer == "down") high = floor - 1;
    }
}

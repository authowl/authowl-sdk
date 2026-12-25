---
'@authowl/core': patch
'@authowl/react': patch
---

People whose device clock is wrong can stay signed in. In a browser that does
not keep AuthOwl's cookie, each request is signed with the time, and the server
refused one that was more than 5 seconds fast or 30 seconds slow. The SDK now
signs with the server's time.

A session read that gets no answer (offline, a rate limit or a server fault) no
longer signs the user out on the page. `useSession()` and `useUser()` keep the
last session and give the failure in `error`. After a sign-out or another change
of the session, a failed read still clears it.

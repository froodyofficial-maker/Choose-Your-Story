# Connecting Choose Your Story to Firebase

Without Firebase, the site runs in **demo mode**: everything works, but stories are saved only in the browser that made them.
After you connect Firebase, **anyone can publish a story and everyone can read it**, and coins, bets, franchises and the leaderboard are shared by everybody.

> **Already connected?** After updating the code, publish the new `firestore.rules` again (step 4) and add the new index (step 5). Without the new rules, coins, bets and franchises are refused with *"Firestore refused the request"*. That's the only extra setup they need.

The whole thing fits in Firebase's free **Spark** plan. You don't need a credit card, because pictures and drawings are stored inside the database rather than in Cloud Storage.

---

## 1. Create a Firebase project

1. Go to <https://console.firebase.google.com> and sign in with a Google account.
2. Click **Create a project** (or **Add project**), give it a name such as `choose-your-story`, and click through the steps. Google Analytics is optional.

## 2. Add a web app and copy its config

1. On the project's home page, click the **`</>` (Web)** icon to add an app.
2. Give it a nickname such as `website`. You can tick **"Also set up Firebase Hosting"** if you want to host the site on Firebase (see step 6).
3. Firebase shows a block of code with `const firebaseConfig = { ... }`. Copy the values.
4. Open **`js/firebase-config.js`** in this project and paste them in:

```js
export const firebaseConfig = {
  apiKey: 'AIza...',
  authDomain: 'your-project.firebaseapp.com',
  projectId: 'your-project',
  storageBucket: 'your-project.firebasestorage.app',
  messagingSenderId: '1234567890',
  appId: '1:1234567890:web:abc123',
};
```

> These values are **not secret**. Firebase web config is designed to be public. Your data is protected by the security rules in step 4.

## 3. Turn on Anonymous sign-in

Every visitor gets a silent anonymous account. They never see a login screen, but the database can tell who owns which story, so only the author can edit or delete it.

1. In the console, open **Build → Authentication** and click **Get started**.
2. Open the **Sign-in method** tab, click **Anonymous**, switch it **on**, and click **Save**.

## 4. Create the database and publish the security rules

1. Open **Build → Firestore Database** and click **Create database**.
2. Choose a location near your readers. Start in **production mode**.
3. Open the **Rules** tab, delete what's there, paste in everything from **`firestore.rules`** in this project, and click **Publish**.

The rules allow these actions:

| Who | Can do |
| --- | --- |
| Anyone | Read published stories, franchises and the leaderboard |
| Any visitor | Create a story or a franchise, and get a wallet with exactly 100 coins |
| The story's author | Edit, unpublish or delete it, see their own drafts, and file it under **their own** franchises |
| Readers | Take a story's bet once, use up tries, and settle it as won or lost |
| Authors | Collect the pot of a bet a reader abandoned for 3 days |
| You (the owner) | Change or delete anything from the Firebase console |

Coins can only move the way a bet says. Every change to someone's coins must match a bet changing state in the same transaction. Nobody can give themselves coins, take more than the stake, bet coins they don't have, or settle a bet twice.

## 5. (Recommended) Add the indexes

The story list is sorted newest-first, and authors look up bets readers abandoned. That needs three small indexes. Without the first two the site still works (it sorts in the browser and prints a warning in the console). Without the third, abandoned bets aren't collected.

The easy way is with the Firebase CLI (step 6), which runs `firebase deploy --only firestore`.
To add them by hand, open **Firestore → Indexes → Composite → Create index** and make these three:

* Collection `stories`: `published` Ascending, `updatedAt` Descending
* Collection `stories`: `ownerUid` Ascending, `updatedAt` Descending
* Collection **group** `challenges`: `authorUid` Ascending, `status` Ascending. Set **Query scope** to **Collection group**.

You can also wait: the first time the site needs an index, the browser console shows an error with a link that creates it for you.

## 6. Put the website online

The site is plain HTML, CSS and JavaScript with no build step. It needs a web server, because opening `index.html` straight from your disk won't work (browsers block JavaScript modules on `file://`).

### Option A: Firebase Hosting (free; everything in one place)

Install [Node.js](https://nodejs.org), then run these from the project folder:

```bash
npm install -g firebase-tools
```

```bash
firebase login
```

```bash
firebase use --add
```

Pick your project when asked. Then deploy the site, the rules and the indexes in one go:

```bash
firebase deploy
```

Your site is now live at `https://YOUR-PROJECT.web.app`.

### Option B: GitHub Pages

1. On GitHub, open the repo's **Settings → Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**, pick `main` and `/ (root)`, and click **Save**.
3. After a minute the site is live at `https://<your-username>.github.io/Choose-Your-Story/`.
4. In the Firebase console, open **Authentication → Settings → Authorized domains**, click **Add domain**, and add `<your-username>.github.io`.

> If you use Option B, still publish the rules (step 4) through the console.

### Testing on your own computer

From the project folder, run:

```bash
npx serve .
```

Or, if you have Python:

```bash
python3 -m http.server 8000
```

Then open the address it prints. `localhost` is already an authorized domain in Firebase.

To try everything without touching your real database, use the Firebase emulators. Set `useEmulators = true` in `js/firebase-config.js` and run:

```bash
firebase emulators:start --only firestore,auth
```

## 7. Check that it works

Open the site. The badge at the top right should say **Live** instead of **Demo mode**. Make a story, click **Publish**, then open the site in another browser or on your phone. The story is there.

---

## Troubleshooting

The site turns the most common Firebase errors into plain-English messages. Here is what they mean:

| Message | Fix |
| --- | --- |
| *Anonymous sign-in is turned off* | Step 3 |
| *Firestore refused the request* | Paste and **Publish** `firestore.rules` (step 4) |
| *This website address is not allowed* | Add your domain under Authentication → Settings → Authorized domains |
| *The apiKey … is wrong* | Copy the config again (step 2) |
| *… doesn't have N coins left to cover this bet* | The author spent or lost their coins. Readers can take the bet again once the author wins some back. |
| Coins, bets or franchises fail but stories work | You're using the old rules. Publish the new `firestore.rules` (step 4). |
| *The page "…" has too much on it* | Each page can hold about 1 MB. The site shrinks pictures automatically, but a page packed with photos can still be too big. Spread them over more pages. |

## Moderating

Anyone can publish, so keep an eye on what goes up. To remove a story, open **Firestore Database → Data → stories**, find it (the title is in the document), and delete the document along with its `pages` sub-collection. Franchises are in `franchises`, and players' names and coins are in `users`. You can rename a player or fix their coins there.

## About coins: please read

The rules make sure coins are only ever moved the way a bet allows: no minting, no overdrafts, no double payouts. But winning is reported by the reader's own browser. The site has no server checking which ending they really reached. So a determined cheater with developer tools could claim a win on a story they took a bet on. The most they can take is that one bet's stake, and only once per story.

Also, accounts are anonymous: clearing the browser or switching devices gives a new player with a fresh 100 coins.

That's fine for a fun leaderboard among friends. Making it cheat-proof would need a server (Firebase Cloud Functions, which requires the paid Blaze plan) to replay each reader's choices and check the ending, plus real sign-in (Google, email…) instead of anonymous accounts.

## How the data is stored

```
stories/{storyId}                 title, description, authorName, ownerUid,
                                  startPageId, pageOrder, published, timestamps…
stories/{storyId}/pages/{pageId}  title, paper, drawing (image), images[], texts[], choices[]
stories/{storyId}/challenges/{uid} one reader's bet: stake, maxTries, triesUsed, status (playing / won / lost)
users/{uid}                       name, coins, won, lost, beaten, defended
franchises/{id}                   name, description, ownerUid, ownerName
```

A story's bet lives on the story document as `bet: { tries, coins }`, and its franchise as `franchiseId` and `franchiseName`.

Each page's drawing and pictures are compressed WebP or PNG images stored inline (about 1 MB maximum per page). Text-box formatting is cleaned before it is displayed, so nobody can sneak scripts into a story.

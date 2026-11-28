# Video script: Agentify Kit (target 1:50, hard limit under 2:00)

The rules require **your own voice** (no AI narration), footage of the project running in a browser,
and no third-party music or trademarks. Record the screen at 1920x1080 in Chrome or Edge, with the
browser zoom at 110%. Use a fresh profile so the panel starts empty. Speak slowly; the word counts
below fit the times.

**Before recording:** open https://quietstack-labs.github.io/agentify-kit/. Under *Your details*, enter
"Sam Rivera", "sam@example.com", "97214" and press Save. Clear the chat by reloading. Keep a second tab open on
`inspect.html`.

| Time | Shot (what's on screen) | Narration (read in your own words) |
| --- | --- | --- |
| 0:00–0:12 | Larkspur home page, hero visible, agent panel open on the right. | "Most small businesses run on a static website. When a customer's AI agent shows up, it can read the page, but it can't price a job or book a visit. This is Larkspur, a small print shop, as an open agentic website." |
| 0:12–0:27 | Click the chip "Quote 250 double-sided business cards on recycled paper". The table streams in. | "I ask for a quote. The agents don't do the maths: they call the shop's own pricing code, the same code the manual quote builder uses. No API key: this is the free demo model running in my browser." |
| 0:27–0:50 | Click "Put 100 riso posters in the quote builder and order it". Pause on the write card, approve it, and the form on the left fills and flashes. Approve the irreversible card. Scroll to *Your requests*. | "Now I ask it to order. The runtime, not the model, owns safety. Filling the form is a write, so I see exactly what will change. Sending the request is irreversible, so I confirm again. I get a reference, and the runtime checks that it really reached the studio's book." |
| 0:50–1:12 | Click "How much to deliver… 97214 same-day?". Hold on the consent card and point at *Destination* and *Private fields sent*. Click *Allow once*, and the courier's answer appears. | "Delivery is handled by a partner, Swift Courier, which is another agentic website on a different origin. Before anything is contacted, I see where it goes and what it gets: only my postcode. My name and email stay here, and my model key never goes to them. Its agents are loaded and run right here in my browser." |
| 1:12–1:25 | Click the *Activity* tab and scroll to the "private context → swift_courier" line. | "Everything is observable: validation, each agent and tool call, my consent decisions, the receipts, and proof that only the allowed field crossed." |
| 1:25–1:38 | Switch to the Inspector tab and click "Tidewhistle Guesthouse (official example)". The score and checks appear. | "Before trusting another site, the inspector reads its public agent files and checks them against the spec. Here's the official reference example: fully conforming." |
| 1:38–1:50 | Open kit.html, scroll past the script tag and the starter generator. End on the GitHub repo page. | "All of this is Agentify Kit: one folder, one script tag, no server, MIT licensed, with 48 tests. Any small business can become part of the open agentic web this afternoon." |

## Shot list checklist
- [ ] Home page with the panel (Demo model badge visible)
- [ ] Quote table streaming
- [ ] Write confirmation and the form filling on the page
- [ ] Irreversible confirmation and the reference under *Your requests*
- [ ] Consent card for `https://raw.githubusercontent.com` with private fields shown
- [ ] Partner answer from Swift Courier
- [ ] Activity log line: private context passed [delivery_postcode], withheld [customer_email, customer_name]
- [ ] Inspector result for the official example
- [ ] Kit page and repo

## Tips
- If you show BYOK, blur the key field or use a throwaway key with a spending limit, and delete the profile afterwards.
- Don't show browser bookmarks, other tabs, notifications or your email.
- Export at 1080p. Upload to YouTube as **Public** and paste the link into the Devpost form.

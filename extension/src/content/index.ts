import { send } from '../shared/send';

// Task 2 stub: proves the content → background channel works.
// Signal collectors + widget arrive in Task 4. No page text is read here.
if (!chrome.extension.inIncognitoContext) {
  void send({ type: 'getStatus' }).then((result) => {
    console.debug('[clippy] content script ready', result);
  });
}

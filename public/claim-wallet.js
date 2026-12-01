// Claim an on-chain agent by signing a short message with its owner wallet (src/claims.js walletMessage).
// No wallet library: the browser wallet's own window.ethereum does the signing. Nothing is sent on-chain.
(function () {
  const form = document.querySelector('form.wallet-claim');
  if (!form) return;
  const status = form.querySelector('.wallet-status');
  const say = (text) => { status.textContent = text; };
  const hex = (text) => `0x${Array.from(new TextEncoder().encode(text), (b) => b.toString(16).padStart(2, '0')).join('')}`;
  form.addEventListener('submit', async (event) => {
    if (form.elements.signature.value) return; // signed: let the form go
    event.preventDefault();
    const wallet = window.ethereum;
    if (!wallet) return say('No browser wallet found. Open this page in a browser with MetaMask, Coinbase Wallet or similar.');
    try {
      say('Check your wallet…');
      const [account] = await wallet.request({ method: 'eth_requestAccounts' });
      const owner = form.dataset.wallet.toLowerCase();
      if (!account || account.toLowerCase() !== owner) {
        return say(`Your wallet is on ${account || 'no account'}. Switch to ${owner}, the wallet that owns this agent, and try again.`);
      }
      const signature = await wallet.request({ method: 'personal_sign', params: [hex(form.dataset.message), account] });
      form.elements.signature.value = signature;
      say('Signed. Checking…');
      form.submit();
    } catch (err) {
      say(err && err.code === 4001 ? 'You cancelled the signature. Nothing was claimed.' : 'The wallet could not sign. Please try again.');
    }
  });
})();

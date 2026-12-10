import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Vidora',
    short_name: 'Vidora',
    description: 'Personal-use YouTube downloader powered by your local yt-dlp & FFmpeg native helper.',
    version: '0.1.0',
    icons: {
      16: 'icon/16.png',
      32: 'icon/32.png',
      48: 'icon/48.png',
      128: 'icon/128.png',
    },
    key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAzBRrGN/SWCFgd3PwwRE22/KQrcKPWG8eOn2P5yoky/9dgFwk6kH0wWdipOyBUxVGMTb3WNC/NoiToERM69stJ0audmw0V8u/YMnNbfBklVby62MIW/N1XAZUD3XD3V8tbja/KxhEDS1duufiXb5MM46Emtb6zOH6yCnY3I+LVP7VNfJI6rw7TtuGEsDKP81PH/7QFa9arbbSZGo1c5oZe7QNQP3WYKs5MeNkn0TQSDCC6KjqsV8HHD3sGJrM41hE88YNaBMAPH+aR7z6eqKSykj4HTKVmNFEblRdUvaJodO8zeRVtzCs2Qit1zF2PRHwN8YFMcNbwS66S82qJ7OchQIDAQAB',
    permissions: ['nativeMessaging', 'storage', 'activeTab', 'cookies'],
    host_permissions: ['https://*.youtube.com/*', 'https://youtu.be/*'],
    action: {
      default_title: 'Vidora',
    },
  },
});


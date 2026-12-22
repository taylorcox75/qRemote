/**
 * App changelog / release notes.
 * Used by the in-app "What's New" panel in Settings.
 * Add new releases at the top.
 */

export interface ChangelogSection {
  title: string;
  items: string[];
}

export interface ChangelogRelease {
  version: string;
  date: string; // ISO date YYYY-MM-DD
  /** Flat bullet list (older releases). Prefer `sections` for new releases. */
  changes?: string[];
  /** Grouped release notes (New Features / Bugs Fixed / Maintenance). */
  sections?: ChangelogSection[];
}
export const CHANGELOG: ChangelogRelease[] = [
  {
    version: '3.9.14',
    date: '2026-12-21',
    sections: [
      {
        title: 'New Features',
        items: [
          'Sort torrents by ETA, with the next to finish first',
          'Resolution badges (4K, 1080p, 720p, SD) on torrents and search results',
          'Hold + in search results to add right away, skipping the add screen',
          'Swipe up to dismiss notifications',
        ],
      },
      {
        title: 'Bugs Fixed',
        items: [
          'Fixed sign-in failing with a 401 error behind some reverse proxies',
          'Adding a grouped search result to the cart now includes all of its sources',
          'Adding a grouped search result keeps the .torrent file instead of swapping it for a magnet',
          'Torrents no longer show through the header when Liquid Glass is off',
          'Reopening the app keeps your torrent list on screen while it updates',
          'Faster recovery when your server session has expired',
          'Switching servers no longer briefly shows an empty torrent list',
          'Editing a category no longer loses its save path in the app',
          'Torrent search now ignores extra spaces around your text',
          'Switching servers no longer briefly shows the previous server’s speed limits or RSS tab',
          'Torrent details no longer pile up requests on slow servers',
          'Settings changed in quick succession are now all saved',
        ],
      },
      {
        title: 'Maintenance',
        items: [
          'Smoother torrent list, especially with many torrents',
          'Less background work on the Transfer screen and while nothing is changing',
          'Improved Italian translation',
          'Updated Expo, React Native and other libraries, including security fixes',
        ],
      },
    ],
  },
  {
    version: '3.9.13',
    date: '2026-11-19',
    sections: [
      {
        title: 'New Features',
        items: [
          'iPhone Duo and iPad: unfold for side-by-side torrents and details, a two-pane Settings, a Transfer dashboard, and two-column search results',
          'Search filters for video codec (x265, x264, AV1) and source (BluRay, REMUX, WEB-DL, WEBRip)',
          'Default minimum seeders for new searches, in Settings → Appearance',
        ],
      },
      {
        title: 'Maintenance',
        items: [
          'Faster connecting: RSS and search plugins load only when you open them',
          'Less load on your server while the app is open',
          'iPhone Duo layout refinements around the side tab bar and status bar',
          'Server list: Connect and Disconnect buttons line up, and the full address is shown',
        ],
      },
    ],
  },
  {
    version: '3.9.12',
    date: '2026-11-17',
    sections: [
      {
        title: 'New Features',
        items: [
          'iPhone Duo support: screens now fit the large inner display, stay clear of the side tab bar and status bar, and adapt when you fold or unfold, with more to come so stay tuned',
          'Italian translation',
        ],
      },
      {
        title: 'Bugs Fixed',
        items: [
          'Test Connection now catches a wrong address or port instead of reporting success from other webserver',
        ],
      },
    ],
  },
  {
    version: '3.9.11',
    date: '2026-11-15',
    sections: [
      {
        title: 'New Features',
        items: [
          'New Liquid Glass design on iOS 26 and later, with a toggle in Settings → Appearance',
          'Refreshed Torrents screen with slimmer cards and a cleaner header',
          'Added a Solid pinned header option to Settings → Appearance',
          'Use another download path is now remembered per server',
        ],
      },
      {
        title: 'Bugs Fixed',
        items: [
          'Fixed a crash right after connecting on iPhone Duo',
          'The sort menu and recent searches now close when you scroll the Torrents list',
          'Improved how global seeding limits are saved to qBittorrent',
          'Improved share limit compatibility with qBittorrent 4.6',
          'Improved RSS rule compatibility with newer qBittorrent versions',
          'New torrents now default to the connected server’s own save path',
          'Add-torrent speed limits now use KiB/s like the rest of the app, with a live converted preview',
          'Clearer message when a torrent can’t be added, such as a duplicate',
          'Speed limit changes now show an error if the server doesn’t apply them',
          'Improved reliability when switching servers or disconnecting',
          'Torrent selection is now cleared when switching servers',
          'Adding several torrents at once now succeeds even when some are already in qBittorrent',
          'Options you edit in the add-torrent screen are no longer reset while it loads',
          'Improved file renaming on qBittorrent 4.3.2',
          'The self-signed certificate setting now works with hosts that include a port or path',
        ],
      },
      {
        title: 'Maintenance',
        items: [
          'Test Connection no longer affects your current connection',
          'Debug reports now hide session cookies and authorization values',
          'Server Settings now show only the options your qBittorrent version supports',
          'Email encryption setting now matches your qBittorrent version',
          'I2P settings are now available on qBittorrent 4.6.1 and later',
          'Improved file renaming and priority compatibility with older qBittorrent versions',
          'Importing servers now keeps your self-signed certificate setting',
        ],
      },
    ],
  },
  {
    version: '3.9.01',
    date: '2026-11-08',
    sections: [
      {
        title: 'New Features',
        items: [
          'Added a Relevance sort to Search, and quality searches like 1080p now also find other versions',
          'Added a Default search sort setting to Settings → Appearance',
        ],
      },
      {
        title: 'Bugs Fixed',
        items: [
          'Fixed a crash right after adding a server on some qBittorrent versions',
          'Long notification and error messages now show in full instead of being cut off',
        ],
      },
      {
        title: 'Maintenance',
        items: [
          'Swipe actions on the torrent list are now rounded pills that grow as you swipe',
          'Upgraded to Expo SDK 58 and React Native 0.88',
        ],
      },
    ],
  },
  {
    version: '3.8.48',
    date: '2026-10-13',
    sections: [
      {
        title: 'New Features',
        items: ['Merhaba Türk arkadaşlarım (Turkish language support)'],
      },
      {
        title: 'Bugs Fixed',
        items: ['Fixed qui proxy (again), 3rd times the charm'],
      },
    ],
  },
  {
    version: '3.8.47',
    date: '2026-10-11',
    sections: [
      {
        title: 'New Features',
        items: [
          'Added recent searches and a clear button to the torrent list search',
          'Added pinning search plugins by tapping their icon to keep favorites at the front',
          'Added theme presets to Settings → Theme',
        ],
      },
      {
        title: 'Bugs Fixed',
        items: [
          'Fixed the connection diagnostic asking for a username and password in qui Proxy mode',
          'Fixed the loading spinner overlapping the torrent search box',
          'Fixed some search results (like LimeTorrents) showing as added but never appearing',
          'Fixed the Search tab search field text being cut off',
        ],
      },
    ],
  },
  {
    version: '3.8.46',
    date: '2026-10-04',
    sections: [
      {
        title: 'New Features',
        items: [
          'Added Polish language support',
          'Added a "Hide zero seeders" option to search results',
          'Added a qui Proxy connection option for servers managed by qui',
          'Added search result filters: names only, text filter, seeders and size ranges',
          'Added sorting and filtering search results by video quality',
          'Added grouping of duplicate search results from different indexers',
        ],
      },
      {
        title: 'Bugs Fixed',
        items: [
          'Fixed the self-signed certificate setting not being remembered after closing the app',
          'Fixed renamed RSS feeds still showing their original name',
        ],
      },
    ],
  },
  {
    version: '3.8.45',
    date: '2026-09-21',
    sections: [
      {
        title: 'New Features',
        items: ['Added a quick server switcher to jump between saved servers'],
      },
      {
        title: 'Bugs Fixed',
        items: [
          'Fixed ETA being hidden while seeding or checking a completed torrent',
          'Fixed requests hanging for up to two minutes when the server becomes unreachable',
          'Fixed Disconnect not working when the server is unreachable',
          'Fixed the screen flashing when connecting to a server from the not-connected screen',
          'Fixed RSS feed articles displaying in random order instead of newest first',
          'Fixed the connectivity logs screen not showing anything useful',
        ],
      },
    ],
  },
  {
    version: '3.8.44',
    date: '2026-09-09',
    sections: [
      {
        title: 'Bugs Fixed',
        items: [
          'Fixed turning off "Create root folder" in the add torrent dialog having no effect',
          'Fixed losing the login session behind some reverse proxies that set their own cookies',
          'Fixed the connection timeout and retry settings being ignored on the first connect after launch',
          'Fixed the retry attempts setting resetting to 3 when set to 0',
          'Fixed a loading screen flashing every time the app was reopened after a quick switch to another app',
        ],
      },
      {
        title: 'Maintenance',
        items: ['Connecting to a server is slightly faster'],
      },
    ],
  },
  {
    version: '3.8.43',
    date: '2026-09-07',
    sections: [
      {
        title: 'Bugs Fixed',
        items: [
          'Fixed the torrent list and torrent detail screen showing old data instead of a loading state while reconnecting after a long time in the background',
          'Fixed an authentication error appearing when opening a torrent before the app finished reconnecting',
        ],
      },
    ],
  },
  {
    version: '3.8.42',
    date: '2026-09-06',
    sections: [
      {
        title: 'Bugs Fixed',
        items: [
          'Fixed swipe actions not lining up with the torrent card',
          'Fixed the delete icon not appearing until a row is swiped most of the way',
          'Fixed the Connect button being unreadable after a connection error',
          'Fixed the torrent list briefly showing "No Torrents" while still connecting',
          'Fixed an authentication error when switching between servers',
          "Fixed a server's badge color changing on every keystroke while typing its name",
          'Feature flagged sound effects',
        ],
      },
    ],
  },
  {
    version: '3.8.41',
    date: '2026-08-30',
    sections: [
      {
        title: 'New Features',
        items: [
          'The disconnected screen now shows an animated ship instead of an icon',
          'Added optional sound effects for torrent actions, customizable per action in Settings',
          'Torrent detail now shows DHT, PeX, LSD, encryption, and private-torrent status',
          'Transfer tab now shows the server’s external IP and how long you’ve been connected',
          'Added a Connection settings screen for listening port, connection limits, proxy server, IP filtering, and I2P',
        ],
      },
      {
        title: 'Bugs Fixed',
        items: [
          'Fixed the tracker count on the torrent detail screen showing double the real number',
          'Fixed the proxy server type not actually saving to the server',
          'Fixed Email Notifications & Automation settings silently showing blank/off values instead of a "not connected" state when disconnected',
        ],
      },
    ],
  },
  {
    version: '3.8.40',
    date: '2026-08-23',
    sections: [
      {
        title: 'New Features',
        items: [
          'Torrents can now be sorted by priority',
          'Added Increase Priority and Decrease Priority actions to the torrent menu',
          'Added support for custom HTTP headers per server, for tunnels and proxies with their own token-based authentication',
        ],
      },
    ],
  },
  {
    version: '3.8.39',
    date: '2026-08-21',
    sections: [
      {
        title: 'New Features',
        items: ['Servers can now be given a custom icon and badge color'],
      },
    ],
  },
  {
    version: '3.8.38',
    date: '2026-08-14',
    sections: [
      {
        title: 'New Features',
        items: ['Trackers now show each tracker’s reported seed and leech counts'],
      },
    ],
  },
  {
    version: '3.8.37',
    date: '2026-08-12',
    sections: [
      {
        title: 'Bugs Fixed',
        items: [
          'Fixed opening a magnet link from the background briefly showing the Add Torrent dialog before dismissing it',
        ],
      },
    ],
  },
  {
    version: '3.8.36',
    date: '2026-08-09',
    sections: [
      {
        title: 'New Features',
        items: ['Added new add dialogue to the search page + cart like functionality'],
      },
      {
        title: 'Bugs Fixed',
        items: [],
      },
    ],
  },
  {
    version: '3.8.35',
    date: '2026-08-04',
    sections: [
      {
        title: 'New Features',
        items: [
          "Automatic Torrent Management can now be toggled from a torrent's detail screen",
          "Added Pause Downloads and Pause Uploads to the Transfer tab's quick actions",
        ],
      },
      {
        title: 'Bugs Fixed',
        items: [
          'Fixed unreadable button text on confirmation and input dialogs in dark mode',
          "Fixed editing a tracker's URL sometimes losing the tracker instead of updating it",
          'Disconnecting a server from Settings now confirms with a toast',
        ],
      },
    ],
  },
  {
    version: '3.8.34',
    date: '2026-07-27',
    sections: [
      {
        title: 'New Features',
        items: [
          'Allow self-signed-certs',
          'Global seeding limits (ratio, seeding time, and what happens when reached) can now be set from the Transfer tab',
          'Added an Unlimited shortcut to the Max Ratio and Max Seeding Time editors on the Transfer tab',
          'File path now suggested from existing torrent paths and support for windows',
        ],
      },
      {
        title: 'Bugs Fixed',
        items: [
          'Fixed a false "couldn\'t read torrent file" error that could briefly flash when opening a .torrent file from a cold launch',
          'Fixed Transfer tab speed numbers getting cut off at higher speeds',
          'Fixed server background restoration bug',
          'Fixed per-torrent speed limits sometimes applying the wrong units',
          'Fixed torrent cards showing "unlimited" for a ratio limit that actually follows the global limit',
          'Fixed the folder-path autocomplete list clipping suggestions instead of scrolling to them',
          'Fixed a brief "not authenticated" flash when reopening the app from the background before it finished reconnecting',
        ],
      },
      {
        title: 'Maintenance',
        items: [
          'Simplified the torrent detail screen’s share-limit rows to remove duplicates',
          'Torrent cards now show download speed before upload speed',
          'Save Path on the torrent detail screen now has dedicated info and edit buttons, with folder autocomplete when editing',
          'Added a tooltip to the torrent detail Rename row clarifying it only renames the torrent in-app, not the file on disk',
        ],
      },
    ],
  },
  {
    version: '3.8.33',
    date: '2026-07-27',
    sections: [
      {
        title: 'Bugs Fixed',
        items: [
          'Fixed torrents that finished downloading (including ones stopped/paused, checking, or queued while at 100%) never showing up under the "Completed" filter — it now matches qBittorrent\'s own definition of complete instead of requiring the exact "uploading" state, and also falls back to 100% progress for torrents qBittorrent leaves reporting a "stopped downloading" state despite having nothing left to download',
          'Fixed a torrent that\'s stopped/paused after finishing showing the status "Paused" — it now says "Completed", matching qBittorrent\'s own WebUI. This also applies immediately when you tap Pause on a finished torrent, instead of showing "Paused" until the next refresh',
        ],
      },
    ],
  },
  {
    version: '3.8.32',
    date: '2026-07-27',
    sections: [
      {
        title: 'Bugs Fixed',
        items: [
          'Fixed being unable to type "-1" (or "-2") for a torrent\'s ratio or seeding time share limit — the numeric keyboard had no minus-sign key',
          'Fixed setting a torrent\'s ratio or seeding time limit failing with "Missing required parameters" on qBittorrent 5.1+',
          'Fixed changing a ratio or seeding time limit silently resetting the torrent\'s share limit action and inactive seeding limit to the server-wide defaults — on servers whose global action is "Remove torrent", this could delete the torrent',
          'Ratio, seeding time and speed limit boxes now reject invalid entries instead of quietly applying "unlimited" (or reporting "NaN"), and offer one-tap Unlimited / Use global shortcuts',
          'The Ratio Limit and Seeding Time Limit rows now read "Global (…)" when the torrent follows the server-wide limit, instead of incorrectly showing "Unlimited"',
          'The torrent screen now tells you when a torrent no longer exists on the server and returns to the list, instead of showing a confusing "Endpoint not found" error',
        ],
      },
    ],
  },
  {
    version: '3.8.31',
    date: '2026-07-26',
    sections: [
      {
        title: 'New Features',
        items: [
          'qBittorrent API key authentication (v5.2.0+ / WebAPI 2.14.1+) alongside username/password and bypass',
          'RSS feeds, auto-download rules, and RSS processing settings from Settings',
          'Server Settings (formerly Torrent List) rebuilt to mirror qBittorrent Downloads — Add Torrent, Files, Save Locations, Automatic Import, plus Advanced email notifications and automation scripts',
          'Export and import your server list from Settings → Servers — passwords and API keys are never included in the file',
          'Custom category and tag sticker colors (Theme & Colors → Category & Tag Colors)',
          'Directory path autocomplete on save-path fields when connected to qBittorrent 5.0+',
          'Settings hub reorganized (Servers → Appearance → Server Settings → RSS → Search Plugins → Advanced), with Community links, Beer Fund / Rate, and a Connection card for Connect or Add Server',
          'Add Torrent now has a Torrent Management Mode (Automatic/Manual) picker seeded from the server default, plus an optional "use another path for incomplete torrents" field',
        ],
      },
      {
        title: 'Bugs Fixed',
        items: [
          'The auto-tag-by-tracker search setting now actually works — the toggle previously did nothing (label clarified; preference key unchanged)',
          'Tab bar: active tab icon and label both use the accent color so the selected tab is clear',
          'RSS "Search for This" re-runs the search when tapped again for the same title',
          'Category rename migrates custom sticker colors, cleans up orphan categories on partial failure, and ignores double-tap Confirm',
          'Delete .torrent File setting supports Never / If Added / Always (matching qBittorrent)',
          'Default Save Path is only cached locally after a successful write to the connected server',
          'Torrents sort menu opens under the sort button',
          'Editing a server updates the Settings connection card immediately, so one-tap Connect no longer retries the old address or credentials',
          'Path autocomplete no longer doubles the path when picking a suggestion, and filters while typing a partial folder name (e.g. /dat)',
          'Path autocomplete now shows the full path in each suggestion and immediately lists the next folder level after you tap a suggestion, instead of going blank until you retype a slash',
          'Disconnecting from a server now sticks across app launches — the app no longer auto-reconnects until you tap Connect again',
          'Settings → Servers now correctly shows Connect after disconnecting instead of always showing Disconnect',
          'The Torrents tab shows the Not Connected quick-connect screen when disconnected instead of the "No Torrents" empty state',
          'The Transfer tab shows the Not Connected quick-connect screen when disconnected instead of "No transfer information"',
          'The Logs screen shows its Not Connected message when disconnected, and clears the previous session\u2019s logs so they can\u2019t mix with the next server\u2019s',
        ],
      },
    ],
  },
  {
    version: '3.8.22',
    date: '2026-07-23',
    changes: ['Dependencies updated'],
  },
  {
    version: '3.8.21',
    date: '2026-07-23',
    changes: [
      'Add Torrent now supports multiple magnet links (put each on its own line) and multiple .torrent files at once — and you can mix magnets and files in the same add — in both the quick dialog and the full add-torrent screen',
      'Fixed the category picker on the add-torrent screen cutting off the bottom of long category lists instead of scrolling',
    ],
  },
  {
    version: '3.8.2',
    date: '2026-07-21',
    changes: [
      'Fixed the "Pause on Add" setting not actually taking effect on qBittorrent 5.0+ servers — it was written to a preference key that a newer qBittorrent no longer recognizes, so the toggle silently reverted whenever the screen reloaded',
      'Fixed magnet and .torrent links not opening the add-torrent dialog when tapped from another app while qRemote was fully closed (cold launch)',
      'Fixed .torrent files opened this way sometimes failing to add because the incoming file became unreadable while the app was still starting up',
      'Moved toast notifications on the Torrents tab down below the search bar so they no longer cover it',
      'Fixed the torrent action menu flashing as it closed after you picked an item',
      'Fixed torrent cards not updating their category, tags, tracker, save path or peer counts until the torrent next changed speed — changes made from the app appeared to do nothing on paused or seeding torrents',
      'Unexpected errors now show a recovery screen with a Try Again button instead of leaving a blank screen you could only escape by force-quitting',
      'The iOS local network permission prompt now explains that qRemote uses your network to reach your qBittorrent server',
      'Fixed deleting a server writing your other servers’ reverse-proxy passwords into unprotected app storage — those passwords are meant to live only in the iOS keychain',
      'Tapping a saved server on the not-connected screen now tells you when the username or password is wrong, instead of just spinning and returning you to the same screen',
      'Fixed your entire server list appearing to be empty if even one saved password could not be read from the keychain',
      'Fixed the "add stopped" option being ignored on qBittorrent 4.x servers — torrents added with it turned on started downloading anyway',
      'Deleting a server now asks you to confirm first, since it also removes that server’s saved password',
      'Disconnecting from Settings now tells you if it fails instead of leaving the screen showing you as still connected',
    ],
  },
  {
    version: '3.8.1',
    date: '2026-07-20',
    changes: [
      'Refreshed torrent cards: each card now shows a tinted state badge, a colored accent border in the torrent’s state color, an inline circular pause/play button next to the progress bar, and a visible menu button',
      'The torrent action menu now opens as a compact popover next to where you tap instead of a bottom sheet',
      'Tightened up the compact torrent card: less padding, shorter cards, and stats (percent, ETA, speeds, ratio) on one line under the name',
      'The detailed card’s extra fields returned to the classic layout with labels above values in a compact grid',
      'Cleaned up the detailed torrent card: roomier padding, a configurable stats grid (3/4/5 columns, default 4) under the progress bar, and the same always-on compact stats line (percent, ETA, speeds, ratio, size) above it',
      'Detailed Card Fields no longer offers toggles for progress, ETA, speeds, ratio, or status — those stay on the always-on header',
      'Torrent detail now shows DL/UL speed, ETA, Ratio, Uploaded, Seeds, Peers, and Availability in a 4-column grid under the progress bar, with Downloaded/Size on their own full-width line so sizes aren’t truncated; Seeds/Peers open the peer list',
      'Torrent detail hero now includes a state badge + pause control, DL/UL speed sparklines, piece map, tracker health dots, copy magnet/hash + reannounce actions, amount-left/time-active chips, last-updated time, and tappable share limits',
      'Reworked the default seeding, upload-only, and up+down state colors: seeding is a dark green, upload-only a brighter green, and simultaneous up+down uses the primary blue, tuned for both light and dark mode',
      'Added Set Upload Limit to the torrent action menu (same KiB/s input as download limit)',
      'Replaced the native delete confirmation alert in the torrent action menu with a themed dialog (Torrent Only / With Files / Cancel)',
      'Fixed the bottom tab bar sometimes disappearing on main tabs after opening Add/Edit Server or other stack screens (looked like a settings sub-page)',
      'Settings sub-pages (Appearance, Theme, Servers, etc.) now keep the bottom tab bar visible instead of opening as full-screen root routes',
      'Torrent detail, files, and manage-trackers now keep the bottom tab bar visible (same as Settings)',
      'Polished the redesign: slightly richer state-badge tint, elevated action popovers and confirm dialogs (real shadow + hairline border), and light haptics on menu/confirm presses',
      'Torrent detail delete now uses the same themed confirm dialog as the list action menu',
      'Swipe-to-delete and bulk multi-select delete also use the themed confirm dialog',
      'Tab bar labels (Torrents, Transfer, Settings, Search) now follow the app language',
    ],
  },
  {
    version: '3.7.14',
    date: '2026-07-18',
    changes: [
      'Fixed a bug where a server host pasted with a trailing slash (e.g. from a full URL) was saved with the slash intact instead of being stripped',
      'Reduced iOS launch/navigation crash risk by deferring deep-link routing until navigation is ready and removing a push/replace race in magnet and .torrent open flows',
      'Reduced iOS background/foreground crash risk by pausing heavy polling while the app is backgrounded and resuming sync/search after UI interactions complete',
    ],
  },
  {
    version: '3.7.13',
    date: '2026-07-18',
    changes: [
      'Fixed unreadable status bar icons (time, battery, signal) when the app is in light mode while the device is in dark mode',
      'Search results now add reliably: direct tracker results go through qBittorrent’s search plugin (qBittorrent 5.0+) for login/cookie handling, while Prowlarr/Jackett results use a direct add so magnet redirects resolve instantly',
      'The search sort menu now closes after picking an option and floats above the filter rows instead of pushing them down',
      'Long-pressing while multi-selecting torrents now opens a bulk actions menu: set category, add/remove tags, verify data, reannounce, resume, pause, and delete',
      'Categories and tags can now be deleted from the server: long-press a chip in the torrent detail category/tags popups, or use the delete buttons in Settings → Torrent Defaults (all with confirmation)',
      'The tag filter now has an Untagged option to show torrents with no tags, matching the category filter’s Uncategorized',
      'The "Added on" field on the detailed torrent card now shows date and time side by side on their own row',
    ],
  },
  {
    version: '3.7.12',
    date: '2026-07-16',
    changes: [
      'Progress and availability now truncate instead of rounding up — an incomplete torrent never shows "100%", and availability below 1.0 never shows "1.000" (below 1.0 the complete file cannot be assembled from connected peers)',
      'Availability is now shown as a ratio to 3 decimals (matching qBittorrent) and appears on the expanded card even when above 1.0',
    ],
  },
  {
    version: '3.7.2',
    date: '2026-07-16',
    changes: [
      'Progress and availability now truncate instead of rounding up — a torrent at 99.96% no longer shows "100%", and availability 0.9999 shows "0.999" instead of "1.00" (below 1.0 the complete file cannot be assembled from connected peers)',
      'Availability is now shown as a ratio to 3 decimals (matching qBittorrent) and appears on the expanded card even when above 1.0',
    ],
  },
  {
    version: '3.7.1',
    date: '2026-07-16',
    changes: [
      'Fixed .torrent files not offering qRemote under "Always Open With" in the Files app — tapping a torrent now opens it in qRemote instead of Preview (previously only the Share sheet worked)',
    ],
  },
  {
    version: '3.7.0',
    date: '2026-07-16',
    changes: [
      'Search is now available to everyone — search your qBittorrent plugins, filter, sort, and add results in one tap',
      'Filter search results by indexer as they load (works with Prowlarr/Jackett), plus category filtering across all plugins',
      'Search results are no longer capped at 200',
      'Search polish: filters collapse as you scroll, double-tap the tab icon to focus the search bar, result-count toast when a search finishes',
      'Fixed toasts freezing the screen on iOS — and they now actually appear on every screen',
      'Fixed an active search being wiped when switching apps — the app now reconnects only when the connection actually dropped',
      'Fixed a crash loop and a stray "Endpoint not found" toast on the search tab',
      'Upgraded to Expo SDK 57 / React Native 0.86 — now requires iOS 16.4 or later',
    ],
  },
  {
    version: '3.6.0',
    date: '2026-07-04',
    changes: ['Enabled search feature flag'],
  },
  {
    version: '3.5.1',
    date: '2026-07-04',
    changes: [
      'qRemote now registers as an "Open In" handler for .torrent files — open a torrent file from another app to add it directly',
      'Fixed connection diagnostic incorrectly reporting login failure on servers that respond with HTTP 204',
      'Compact torrent cards now show the seed ratio once a torrent is complete',
      'Added Popularity (qBittorrent 5.x) to detailed cards and the torrent detail screen',
      'Fixed Basic Auth toggle being clipped off the card edge on the server add/edit screens',
      'Translated the entire torrent detail screen into Spanish, Chinese, French and German (previously showed English)',
      'Translated most remaining screens (settings, transfer, logs, trackers, search) into Spanish, Chinese, French, German and Russian — previously showed English in several places',
      'Improved accessibility: added descriptive labels to icon-only buttons throughout the app for screen reader support',
      'Fixed a few hardcoded colors that did not adapt to dark mode (filter menu dividers, bulk-select bar border, download progress glow effect)',
      'Search results no longer show duplicate entries and scroll more smoothly',
      'Fixed "Run Full Diagnostic" falsely reporting HTTP 403 on the API check step for servers the app can otherwise connect to, by fixing the diagnostic\'s unreliable session-cookie capture',
    ],
  },
  {
    version: '3.4.2',
    date: '2026-06-27',
    changes: [
      'Expanded torrent card now shows details in a two-column grid, cutting card height roughly in half',
      'Detail card field toggles (ETA, speeds, availability, seeding time) now always appear when enabled, showing — when no live data is available',
      'Set Category popup redesigned to match the Tags popup: chip-based selection, all server categories listed, create new inline',
      'Creating a new category from the torrent detail screen is now fixed — categories are properly saved to the server before being assigned',
      'Tags displayed in the torrent detail screen now appear as individual chips matching the Category badge style',
      'Improved qBittorrent v4.x compatibility',
      'Added category and tag filters to the torrents tab — tap the Category or Tags chip in the filter row to narrow the list',
      'Tag filters use OR semantics: a torrent matches if it has any of the selected tags',
      'Filter selections are remembered across sessions',
      'Search plugin support (feature flag - disabled for App Store builds)',
      'Added optional Basic Auth credentials for servers behind a reverse proxy',
    ],
  },
  {
    version: '3.3.0',
    date: '2026-06-05',
    changes: [
      'Theme now follows your system light/dark appearance automatically',
      'Added server fallback URL support with automatic failover',
      'Fixed top safe-area background color in tabs so the status bar matches',
    ],
  },
  {
    version: '3.2.1',
    date: '2026-05-29',
    changes: ['Minor bugfixes'],
  },
  {
    version: '3.2.0',
    date: '2026-05-29',
    changes: ['Search plugin support'],
  },
  {
    version: '3.1.2',
    date: '2026-05-29',
    changes: [
      'Fixed alternative speed limit units, key handling, and IEC labels',
      'Added ability to rename files and folders from the file browser',
    ],
  },
  {
    version: '3.1.1',
    date: '2026-05-26',
    changes: [
      'Improved authentication to support qBittorrent 5.x 204 + Set-Cookie login responses',
    ],
  },
  {
    version: '3.1.0',
    date: '2026-04-11',
    changes: [
      'Replaced all Alert.prompt dialogs with InputModal for consistent cross-platform text input',
      'Resolved Rules of Hooks violation in Confetti component — confetti animations are now reliable',
      'Fixed pause button missing onPress handler in torrent cards',
      'Corrected background color reference in root layout and trimmed trailing space from app name',
    ],
  },
  {
    version: '3.0.1',
    date: '2026-03-31',
    changes: [
      'Added Russian (ru) translation',
      'Fixed card view layout inconsistencies in the torrent list',
    ],
  },
  {
    version: '3.0.0',
    date: '2026-03-28',
    changes: [
      'Full UI overhaul: redesigned navigation, typography, and layout for a more polished, consistent experience across all screens',
      'Refactored core connection layer for improved reliability, faster reconnects, and cleaner error surfacing',
      'Torrent list performance improvements — large libraries scroll noticeably smoother with reduced re-render overhead',
      'Consolidated settings architecture: preferences, server config, and theme controls unified under a single, restructured settings flow',
    ],
  },
  {
    version: '2.2.0',
    date: '2026-03-11',
    changes: [
      'Quick-connect: tap any saved server directly from the not-connected screen — no digging through Settings',
      'Torrent detail view now live-updates automatically, so progress, speed, and state stay current without a manual pull-to-refresh',
      'Transfer tab recovers silently from brief connection drops instead of throwing a full error screen',
      'Settings preferences now actually do something — connection timeout, retry attempts, haptic feedback, pause-on-add, and more are wired up end-to-end',
      'Bottom tab bar color is now consistent across all tabs',
      'Upload-only torrent state color updated to a cleaner green',
    ],
  },
  {
    version: '2.1.2',
    date: '2026-03-11',
    changes: [
      'Fixed torrent state colors: torrents uploading and downloading uses user defined theme',
    ],
  },
  {
    version: '2.1.1',
    date: '2026-03-01',
    changes: [
      'Files: file tree no longer collapses after toggling download or changing priority',
      'Files: long and nested file names wrap to multiple lines instead of being cut off',
      'Files: "Change Priority" bulk button to set priority for all selected files (themed menu)',
      'Files: fixed file count display layout (selected/total no longer cut off)',
    ],
  },
  {
    version: '2.1.0',
    date: '2025-02-27',
    changes: [
      'Customizable torrent state colors in Theme & Colors (downloading, seeding, upload only, error, stalled, paused, checking, metadata, queued, other)',
      'Separate reset-to-default for torrent state colors (Advanced colors reset unchanged)',
      'Torrent state colors section moved above Advanced colors in theme settings',
    ],
  },
  {
    version: '2.0.2',
    date: '2025-02-26',
    changes: ['Fixed default save path updates not being applied on the qBittorrent server'],
  },
  {
    version: '2.0.1',
    date: '2026-02-19',
    changes: [
      'Fixed transfer stats (free disk space, queued size, avg queue time) disappearing after switching server',
      "What's New popup updated with v2.0.0 and v1.1.3 release notes",
    ],
  },
  {
    version: '2.0.0',
    date: '2026-02-18',
    changes: [
      'Export logs with connectivity logging and debug panel export button',
      'Applied Apple developer NSAllowsArbitraryLoads flag',
      'Info button for torrent seed percent/leech',
      'Sorting by ratio',
      'Language translation support',
    ],
  },
  {
    version: '1.1.3',
    date: '2026-02-06',
    changes: [
      'Bugfix: hostname handling',
      'Fix protocol prefix handling and add community links',
      'General bugfix and cleanup',
    ],
  },
  {
    version: '1.1.2',
    date: '2026-02-05',
    changes: [
      'Backwards compatibility improvements for existing server configs',
      'Fixed basePath persistence for reverse proxy users',
      'Normalized host format on load to prevent double-protocol issues on upgrade',
      'Include basePath in settings export and import',
      'Defensive theme loading for legacy preference formats',
      'Coerce numeric preferences (timeouts, intervals) for robustness',
    ],
  },
  {
    version: '1.1.1',
    date: '2026-02-02',
    changes: [
      'Fixed protocol prefix handling - no more double http:// issues',
      'Simplified server configuration with helpful tooltips',
      'Added cancel button during connection testing',
      'Removed confusing Base Path field',
      "Added What's New section",
      'Improved UX with cleaner placeholders and info icons',
    ],
  },
  {
    version: '1.1.0',
    date: '2026-02-01',
    changes: [
      'Fixed hostname handling and connection issues',
      'Improved loading screen experience',
      'Better background app restoration',
    ],
  },
  {
    version: '1.0.6',
    date: '2024-12-16',
    changes: ['Fixed popup and Android localhost issues', 'General stability improvements'],
  },
  {
    version: '1.0.5',
    date: '2024-12-14',
    changes: [
      'Major UI cleanup and enhancements',
      'Improved add server form robustness',
      'Added credential toggle for local networks',
      'Fixed Android server configuration issues',
    ],
  },
];

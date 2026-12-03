export const recordedProfileId = 'b1dcc9dd-5262-4d8d-a863-c897e6d979b9';

export const recordedDefaultProfile = "'b1dcc9dd-5262-4d8d-a863-c897e6d979b9'\n";

export const recordedProfileListing = `org.gnome.Terminal.Legacy.Profile audible-bell true
org.gnome.Terminal.Legacy.Profile background-color '#ffffff'
org.gnome.Terminal.Legacy.Profile background-transparency-percent 50
org.gnome.Terminal.Legacy.Profile backspace-binding 'ascii-delete'
org.gnome.Terminal.Legacy.Profile bold-color '#000000'
org.gnome.Terminal.Legacy.Profile bold-color-same-as-fg true
org.gnome.Terminal.Legacy.Profile bold-is-bright false
org.gnome.Terminal.Legacy.Profile cell-height-scale 1.0
org.gnome.Terminal.Legacy.Profile cell-width-scale 1.0
org.gnome.Terminal.Legacy.Profile cjk-utf8-ambiguous-width 'narrow'
org.gnome.Terminal.Legacy.Profile cursor-background-color '#000000'
org.gnome.Terminal.Legacy.Profile cursor-blink-mode 'system'
org.gnome.Terminal.Legacy.Profile cursor-colors-set false
org.gnome.Terminal.Legacy.Profile cursor-foreground-color '#ffffff'
org.gnome.Terminal.Legacy.Profile cursor-shape 'block'
org.gnome.Terminal.Legacy.Profile custom-command ''
org.gnome.Terminal.Legacy.Profile default-size-columns 80
org.gnome.Terminal.Legacy.Profile default-size-rows 24
org.gnome.Terminal.Legacy.Profile delete-binding 'delete-sequence'
org.gnome.Terminal.Legacy.Profile enable-bidi true
org.gnome.Terminal.Legacy.Profile enable-shaping true
org.gnome.Terminal.Legacy.Profile enable-sixel false
org.gnome.Terminal.Legacy.Profile encoding 'UTF-8'
org.gnome.Terminal.Legacy.Profile exit-action 'close'
org.gnome.Terminal.Legacy.Profile font 'Monospace 12'
org.gnome.Terminal.Legacy.Profile foreground-color '#171421'
org.gnome.Terminal.Legacy.Profile highlight-background-color '#000000'
org.gnome.Terminal.Legacy.Profile highlight-colors-set false
org.gnome.Terminal.Legacy.Profile highlight-foreground-color '#ffffff'
org.gnome.Terminal.Legacy.Profile login-shell false
org.gnome.Terminal.Legacy.Profile palette ['#171421', '#c01c28', '#26a269', '#a2734c', '#12488b', '#a347ba', '#2aa1b3', '#d0cfcc', '#5e5c64', '#f66151', '#33da7a', '#e9ad0c', '#2a7bde', '#c061cb', '#33c7de', '#ffffff']
org.gnome.Terminal.Legacy.Profile preserve-working-directory 'safe'
org.gnome.Terminal.Legacy.Profile rewrap-on-resize true
org.gnome.Terminal.Legacy.Profile scroll-on-insert true
org.gnome.Terminal.Legacy.Profile scroll-on-keystroke true
org.gnome.Terminal.Legacy.Profile scroll-on-output false
org.gnome.Terminal.Legacy.Profile scrollback-lines 10000
org.gnome.Terminal.Legacy.Profile scrollback-unlimited false
org.gnome.Terminal.Legacy.Profile scrollbar-policy 'always'
org.gnome.Terminal.Legacy.Profile text-blink-mode 'always'
org.gnome.Terminal.Legacy.Profile use-custom-command false
org.gnome.Terminal.Legacy.Profile use-system-font true
org.gnome.Terminal.Legacy.Profile use-theme-colors true
org.gnome.Terminal.Legacy.Profile use-theme-transparency true
org.gnome.Terminal.Legacy.Profile use-transparent-background false
org.gnome.Terminal.Legacy.Profile visible-name 'Unnamed'
org.gnome.Terminal.Legacy.Profile word-char-exceptions @ms nothing
`;

export const recordedInterfaceListing = `org.gnome.desktop.interface avatar-directories @as []
org.gnome.desktop.interface can-change-accels false
org.gnome.desktop.interface clock-format '24h'
org.gnome.desktop.interface clock-show-date true
org.gnome.desktop.interface clock-show-seconds false
org.gnome.desktop.interface clock-show-weekday false
org.gnome.desktop.interface color-scheme 'prefer-dark'
org.gnome.desktop.interface cursor-blink true
org.gnome.desktop.interface cursor-blink-time 1200
org.gnome.desktop.interface cursor-blink-timeout 10
org.gnome.desktop.interface cursor-size 32
org.gnome.desktop.interface cursor-theme 'Yaru'
org.gnome.desktop.interface document-font-name 'Sans 11'
org.gnome.desktop.interface enable-animations true
org.gnome.desktop.interface enable-hot-corners false
org.gnome.desktop.interface font-antialiasing 'rgba'
org.gnome.desktop.interface font-hinting 'slight'
org.gnome.desktop.interface font-name 'Ubuntu Sans 11'
org.gnome.desktop.interface font-rgba-order 'rgb'
org.gnome.desktop.interface gtk-color-palette 'black:white:gray50:red:purple:blue:light blue:green:yellow:orange:lavender:brown:goldenrod4:dodger blue:pink:light green:gray10:gray30:gray75:gray90'
org.gnome.desktop.interface gtk-color-scheme ''
org.gnome.desktop.interface gtk-enable-primary-paste true
org.gnome.desktop.interface gtk-im-module ''
org.gnome.desktop.interface gtk-im-preedit-style 'callback'
org.gnome.desktop.interface gtk-im-status-style 'callback'
org.gnome.desktop.interface gtk-key-theme 'Default'
org.gnome.desktop.interface gtk-theme 'Yaru-sage-dark'
org.gnome.desktop.interface gtk-timeout-initial 200
org.gnome.desktop.interface gtk-timeout-repeat 20
org.gnome.desktop.interface icon-theme 'Yaru-sage'
org.gnome.desktop.interface locate-pointer true
org.gnome.desktop.interface menubar-accel 'F10'
org.gnome.desktop.interface menubar-detachable false
org.gnome.desktop.interface menus-have-tearoff false
org.gnome.desktop.interface monospace-font-name 'Ubuntu Sans Mono 13'
org.gnome.desktop.interface overlay-scrolling true
org.gnome.desktop.interface scaling-factor uint32 0
org.gnome.desktop.interface show-battery-percentage false
org.gnome.desktop.interface text-scaling-factor 1.0
org.gnome.desktop.interface toolbar-detachable false
org.gnome.desktop.interface toolbar-icons-size 'large'
org.gnome.desktop.interface toolbar-style 'both-horiz'
org.gnome.desktop.interface toolkit-accessibility false
`;

export const recordedYaruResourceList = `/com/ubuntu/themes/Yaru-sage-dark/3.0/assets/text-select-start.png
/com/ubuntu/themes/Yaru-sage-dark/3.0/gtk-dark.css
/com/ubuntu/themes/Yaru-sage-dark/3.0/gtk.css
`;

export const recordedYaruImportCss = `@import url("resource:///com/ubuntu/themes/Yaru-sage-dark/3.0/gtk.css");
`;

export const recordedYaruCssExcerpt = `  .nautilus-window paned > separator {
    background-image: image(#151515); }
    .nautilus-window paned > separator:backdrop {
      background-image: image(rgba(24, 24, 24, 0.3)); }
  .nautilus-window .nautilus-canvas-item {
    outline-width: 0;
    background-color: rgba(247, 247, 247, 0.05); }
    .nautilus-window .nautilus-canvas-item:selected:not(:backdrop) {
      color: white; }
      .nautilus-window .nautilus-canvas-item:selected:not(:backdrop):dir(ltr), .nautilus-window .nautilus-canvas-item:selected:not(:backdrop):dir(rtl) {
        background-color: #657B69; }
    .nautilus-window .nautilus-canvas-item:not(:focus):not(:dir(ltr)):not(:dir(rtl)) {
      background: white; }
    .nautilus-window .nautilus-canvas-item:backdrop:selected {
      background-color: #657B69;
      color: rgba(255, 255, 255, 0.55); }

terminal-window .terminal-screen {
  background-color: #300A24;
  color: white; }
  terminal-window .terminal-screen:backdrop {
    background-color: #380c2a;
    color: rgba(255, 255, 255, 0.55); }

terminal-window notebook scrollbar {
  background-color: transparent;
  border-color: transparent; }
  terminal-window notebook scrollbar:backdrop {
    background-color: transparent;
    border-color: transparent; }
  terminal-window notebook scrollbar slider {
`;

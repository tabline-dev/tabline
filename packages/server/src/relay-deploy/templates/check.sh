report() {
  echo "::check $1 $2 $3"
}

if [ "$(id -u)" = 0 ]; then
  report root pass "the install runs as root"
else
  report root fail "the install needs root; log in as root"
fi

missing=
for tool in __PROGRAMS__; do
  command -v "$tool" >/dev/null 2>&1 || missing="$missing $tool"
done
if [ -z "$missing" ]; then
  report programs pass "all the programs the install needs are there"
else
  report programs fail "missing on the server:$missing"
fi

machine=$(uname -m)
if [ "$machine" = x86_64 ]; then
  report architecture pass "x86_64"
else
  report architecture fail "the server is $machine; only x86_64 is supported"
fi

if [ -d /etc/nginx/sites-available ] && [ -d /etc/nginx/sites-enabled ]; then
  report nginx-sites pass "nginx keeps sites in sites-available and sites-enabled"
else
  report nginx-sites fail "nginx has no sites-available and sites-enabled folders"
fi

domain_pattern=${domain//./\\.}
if grep -rlsE "server_name[^;]*[[:space:]]$domain_pattern[[:space:];]" /etc/nginx/sites-enabled/ | grep -vx /etc/nginx/sites-enabled/tracker-relay.conf | grep -q .; then
  report domain-free fail "another nginx site already serves $domain"
else
  report domain-free pass "no other nginx site serves $domain"
fi

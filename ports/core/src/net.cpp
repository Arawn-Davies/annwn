#include "net.h"

#include <atomic>
#include <map>
#include <mutex>

static std::atomic<bool> stopped{false};
void net::stop(bool on) { stopped = on; }

#if defined(_WIN32) || defined(ARDUDWY_CURL)
// Your key goes in a header, never in the address: addresses are kept in logs.
#define KEY_HEADER "X-Annwn-Key: "
#endif

#if defined(_WIN32)
#include <windows.h>
#include <winhttp.h>

namespace {
std::wstring wide(const std::string& s) { return std::wstring(s.begin(), s.end()); }  // (addresses are plain ASCII)

struct Handle {
  HINTERNET h = nullptr;
  ~Handle() {
    if (h) WinHttpCloseHandle(h);
  }
};

std::string why() {
  const DWORD e = GetLastError();
  switch (e) {
    case ERROR_WINHTTP_NAME_NOT_RESOLVED: return "its name isn't known (is this PC online?)";
    case ERROR_WINHTTP_CANNOT_CONNECT: return "nothing answers there";
    case ERROR_WINHTTP_TIMEOUT: return "it took too long to answer";
    case ERROR_WINHTTP_SECURE_FAILURE: return "its certificate isn't trusted";
    case ERROR_WINHTTP_CONNECTION_ERROR: return "the connection was cut";
    default: return "error " + std::to_string(e);
  }
}

/** The connection to a server, kept: WinHTTP uses its sockets again, on every thread. */
HINTERNET server(const std::wstring& host, INTERNET_PORT port) {
  // (never let go: a thread may still be asking as the program ends)
  static std::mutex& lock = *new std::mutex;
  static HINTERNET session = nullptr;
  static auto& known = *new std::map<std::pair<std::wstring, INTERNET_PORT>, HINTERNET>;
  std::lock_guard<std::mutex> g(lock);
  if (!session) {
    session = WinHttpOpen(L"Annwn", WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
    if (!session) return nullptr;
    WinHttpSetTimeouts(session, 10000, 10000, 30000, 30000);
  }
  HINTERNET& c = known[{host, port}];
  if (!c) c = WinHttpConnect(session, host.c_str(), port, 0);
  return c;
}

net::Reply ask(const wchar_t* method, const std::string& url, const std::string& headers, const std::string& body) {
  net::Reply r;
  if (stopped) return r.error = "it was given up", r;
  const std::wstring u = wide(url);
  URL_COMPONENTS c{};
  c.dwStructSize = sizeof c;
  wchar_t host[256], path[2048];
  c.lpszHostName = host, c.dwHostNameLength = 256;
  c.lpszUrlPath = path, c.dwUrlPathLength = 2048;
  if (!WinHttpCrackUrl(u.c_str(), 0, 0, &c)) return r.error = "not a web address", r;
  const HINTERNET to = server(host, c.nPort);
  if (!to) return r.error = why(), r;
  Handle q{WinHttpOpenRequest(to, method, path, nullptr, WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES, c.nScheme == INTERNET_SCHEME_HTTPS ? WINHTTP_FLAG_SECURE : 0)};
  if (!q.h) return r.error = why(), r;
  DWORD never = WINHTTP_OPTION_REDIRECT_POLICY_NEVER;  // (your key goes to the server it's for, and nowhere it points to)
  WinHttpSetOption(q.h, WINHTTP_OPTION_REDIRECT_POLICY, &never, sizeof never);
  const std::wstring h = wide(headers);
  if (!WinHttpSendRequest(q.h, h.c_str(), DWORD(h.size()), body.empty() ? WINHTTP_NO_REQUEST_DATA : const_cast<char*>(body.data()), DWORD(body.size()), DWORD(body.size()), 0) ||
      !WinHttpReceiveResponse(q.h, nullptr))
    return r.error = why(), r;
  DWORD status = 0, n = sizeof status;
  WinHttpQueryHeaders(q.h, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, WINHTTP_HEADER_NAME_BY_INDEX, &status, &n, WINHTTP_NO_HEADER_INDEX);
  wchar_t coding[32] = L"";
  n = sizeof coding;
  if (WinHttpQueryHeaders(q.h, WINHTTP_QUERY_CONTENT_ENCODING, WINHTTP_HEADER_NAME_BY_INDEX, coding, &n, WINHTTP_NO_HEADER_INDEX)) r.squeezed = std::wstring(coding) == L"gzip";
  for (;;) {
    DWORD ready = 0, got = 0;
    if (!WinHttpQueryDataAvailable(q.h, &ready)) return r.body.clear(), r.error = why(), r;
    if (!ready) break;
    const size_t at = r.body.size();
    r.body.resize(at + ready);
    if (!WinHttpReadData(q.h, &r.body[at], ready, &got)) return r.body.clear(), r.error = why(), r;
    r.body.resize(at + got);
    if (!got) break;
  }
  r.status = int(status);
  return r;
}
}  // namespace

bool net::able() { return true; }

net::Reply net::get(const std::string& url, const std::string& key) { return ask(L"GET", url, std::string(KEY_HEADER) + key + "\r\nAccept-Encoding: gzip\r\n", ""); }

net::Reply net::post(const std::string& url, const std::string& key, const std::string& body) {
  return ask(L"POST", url, std::string(KEY_HEADER) + key + "\r\nContent-Type: application/json\r\n", body);
}

void net::hangUp() {}

#elif defined(ARDUDWY_CURL)
#include <curl/curl.h>

namespace {
std::string why(CURLcode e) {
  switch (e) {
    case CURLE_COULDNT_RESOLVE_HOST: return "its name isn't known (are you online?)";
    case CURLE_COULDNT_CONNECT: return "nothing answers there";
    case CURLE_OPERATION_TIMEDOUT: return "it took too long to answer";
    case CURLE_ABORTED_BY_CALLBACK: return "it was given up";
    case CURLE_PEER_FAILED_VERIFICATION: return "its certificate isn't trusted";
    default: return curl_easy_strerror(e);
  }
}

/** A thread's own connection, kept open from one question to the next. */
struct Line {
  CURL* c = nullptr;
  ~Line() { close(); }
  void close() {
    if (c) curl_easy_cleanup(c);
    c = nullptr;
  }
};
thread_local Line line;

size_t take(char* p, size_t one, size_t n, void* to) {
  static_cast<std::string*>(to)->append(p, one * n);
  return one * n;
}

size_t header(char* p, size_t one, size_t n, void* to) {
  std::string h(p, one * n);
  for (char& c : h) c = char(std::tolower(static_cast<unsigned char>(c)));
  if (h.rfind("content-encoding:", 0) == 0 && h.find("gzip") != std::string::npos) static_cast<net::Reply*>(to)->squeezed = true;
  return one * n;
}

net::Reply ask(const std::string& url, const std::string& key, const std::string* body) {
  static std::once_flag once;
  std::call_once(once, [] { curl_global_init(CURL_GLOBAL_DEFAULT); });
  net::Reply r;
  if (!line.c) line.c = curl_easy_init();
  if (!line.c) return r.error = "libcurl won't start", r;
  CURL* c = line.c;
  curl_easy_reset(c);  // (its connections stay open)
  curl_slist* h = curl_slist_append(nullptr, (std::string(KEY_HEADER) + key).c_str());
  h = curl_slist_append(h, body ? "Content-Type: application/json" : "Accept-Encoding: gzip");
  curl_easy_setopt(c, CURLOPT_URL, url.c_str());
  curl_easy_setopt(c, CURLOPT_HTTPHEADER, h);
  curl_easy_setopt(c, CURLOPT_USERAGENT, "Annwn");
  curl_easy_setopt(c, CURLOPT_NOSIGNAL, 1L);
  curl_easy_setopt(c, CURLOPT_CONNECTTIMEOUT, 10L);
  curl_easy_setopt(c, CURLOPT_LOW_SPEED_LIMIT, 1L);  // (cut off if nothing at all comes for half a minute)
  curl_easy_setopt(c, CURLOPT_LOW_SPEED_TIME, 30L);
  curl_easy_setopt(c, CURLOPT_NOPROGRESS, 0L);  // (it's asked, as it goes, whether to give up)
  curl_easy_setopt(c, CURLOPT_XFERINFOFUNCTION, +[](void*, curl_off_t, curl_off_t, curl_off_t, curl_off_t) { return stopped ? 1 : 0; });
  curl_easy_setopt(c, CURLOPT_WRITEFUNCTION, take);
  curl_easy_setopt(c, CURLOPT_WRITEDATA, &r.body);
  curl_easy_setopt(c, CURLOPT_HEADERFUNCTION, header);
  curl_easy_setopt(c, CURLOPT_HEADERDATA, &r);
  if (body) {
    curl_easy_setopt(c, CURLOPT_POSTFIELDS, body->data());
    curl_easy_setopt(c, CURLOPT_POSTFIELDSIZE, long(body->size()));
  }
  const CURLcode e = curl_easy_perform(c);
  curl_slist_free_all(h);
  if (e != CURLE_OK) return r.body.clear(), r.error = why(e), r;
  long status = 0;
  curl_easy_getinfo(c, CURLINFO_RESPONSE_CODE, &status);
  r.status = int(status);
  return r;
}
}  // namespace

bool net::able() { return true; }

net::Reply net::get(const std::string& url, const std::string& key) { return ask(url, key, nullptr); }

net::Reply net::post(const std::string& url, const std::string& key, const std::string& body) { return ask(url, key, &body); }

void net::hangUp() { line.close(); }

#else
void net::hangUp() {}
static net::Reply none() {
  net::Reply r;
  r.error = "this build can't go online";
  return r;
}
bool net::able() { return false; }
net::Reply net::get(const std::string&, const std::string&) { return none(); }
net::Reply net::post(const std::string&, const std::string&, const std::string&) { return none(); }
#endif

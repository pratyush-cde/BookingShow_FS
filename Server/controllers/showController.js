import axios from "axios";
import https from "node:https";
import { Resolver, lookup } from "node:dns";

const tmdbResolver = new Resolver();
tmdbResolver.setServers(["1.1.1.1", "8.8.8.8"]);

const tmdbHttpsAgent = new https.Agent({
  lookup(hostname, options, callback) {
    if (hostname !== "api.themoviedb.org") {
      return lookup(hostname, options, callback);
    }

    tmdbResolver.resolve4(hostname, (error, addresses) => {
      if (error) return callback(error);

      if (options?.all) {
        return callback(
          null,
          addresses.map((address) => ({ address, family: 4 })),
        );
      }

      callback(null, addresses[0], 4);
    });
  },
});

export const getNowPlayingMovies = async (req, res) => {
  if (!process.env.TMDB_API_KEY) {
    return res.status(500).json({
      success: false,
      message: "TMDB_API_KEY is not configured on the server.",
    });
  }

  try {
    const { data } = await axios.get(
      "https://api.themoviedb.org/3/movie/now_playing",
      {
        headers: { Authorization: `Bearer ${process.env.TMDB_API_KEY}` },
        timeout: 30000,
        httpsAgent: tmdbHttpsAgent,
      },
    );

    const movies = data.results;
    res.json({ success: true, movies });
  } catch (error) {
    // Avoid logging the full Axios error because it can contain the auth header.
    console.error("TMDB now-playing request failed:", error.code || error.message);

    const isNetworkError = ["ETIMEDOUT", "ECONNABORTED", "ENOTFOUND", "ECONNREFUSED"].includes(
      error.code,
    );
    const status = isNetworkError ? 503 : error.response?.status || 502;

    res.status(status).json({
      success: false,
      message: isNetworkError
        ? "TMDB is unreachable from the server. Check the server's internet connection, VPN, firewall, or DNS settings."
        : error.response?.data?.status_message || "TMDB request failed.",
    });
  }
};

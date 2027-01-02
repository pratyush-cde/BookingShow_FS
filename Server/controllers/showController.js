import axios from "axios";
import https from "node:https";
import { Resolver, lookup } from "node:dns";
import Movie from "../models/Movie.js";
import Show from "../models/Show.js";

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

//API to get now playing movies from TMDB API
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
    console.error(
      "TMDB now-playing request failed:",
      error.code || error.message,
    );

    const isNetworkError = [
      "ETIMEDOUT",
      "ECONNABORTED",
      "ENOTFOUND",
      "ECONNREFUSED",
    ].includes(error.code);
    const status = isNetworkError ? 503 : error.response?.status || 502;

    res.status(status).json({
      success: false,
      message: isNetworkError
        ? "TMDB is unreachable from the server. Check the server's internet connection, VPN, firewall, or DNS settings."
        : error.response?.data?.status_message || "TMDB request failed.",
    });
  }
};

// API to add a new show to the database.
export const addShow = async (req, res) => {
  const { movieId, showsInput, showPrice } = req.body;
  const parsedShowPrice = Number(showPrice);

  if (
    !movieId ||
    !Array.isArray(showsInput) ||
    showsInput.length === 0 ||
    !Number.isFinite(parsedShowPrice) ||
    parsedShowPrice < 0
  ) {
    return res.status(400).json({
      success: false,
      message: "movieId, showsInput, and a valid showPrice are required.",
    });
  }

  if (!process.env.TMDB_API_KEY) {
    return res.status(500).json({
      success: false,
      message: "TMDB_API_KEY is not configured on the server.",
    });
  }

  try {
    let movie = await Movie.findById(movieId);

    if (!movie) {
      const requestConfig = {
        headers: { Authorization: `Bearer ${process.env.TMDB_API_KEY}` },
        timeout: 30000,
        httpsAgent: tmdbHttpsAgent,
      };
      const [movieDetailsResponse, movieCreditsResponse] = await Promise.all([
        axios.get(
          `https://api.themoviedb.org/3/movie/${encodeURIComponent(movieId)}`,
          requestConfig,
        ),
        axios.get(
          `https://api.themoviedb.org/3/movie/${encodeURIComponent(movieId)}/credits`,
          requestConfig,
        ),
      ]);

      const movieApiData = movieDetailsResponse.data;
      const movieCreditsData = movieCreditsResponse.data;
      movie = await Movie.create({
        _id: String(movieId),
        title: movieApiData.title,
        overview: movieApiData.overview || "",
        poster_path: movieApiData.poster_path || "",
        backdrop_path: movieApiData.backdrop_path || "",
        genres: movieApiData.genres || [],
        casts: movieCreditsData.cast || [],
        release_date: movieApiData.release_date || "",
        original_language: movieApiData.original_language,
        tagline: movieApiData.tagline || "",
        vote_average: movieApiData.vote_average ?? 0,
        runtime: movieApiData.runtime ?? 0,
      });
    }

    const showsToCreate = [];
    for (const show of showsInput) {
      if (!show?.date || !Array.isArray(show.time)) continue;

      for (const time of show.time) {
        const showDateTime = new Date(`${show.date}T${time}`);
        if (Number.isNaN(showDateTime.getTime())) continue;

        showsToCreate.push({
          movie: String(movieId),
          showDateTime,
          showPrice: parsedShowPrice,
          occupiedSeats: {},
        });
      }
    }

    if (showsToCreate.length === 0) {
      return res.status(400).json({
        success: false,
        message: "showsInput must include at least one valid date and time.",
      });
    }

    await Show.insertMany(showsToCreate);
    return res.json({
      success: true,
      message: "Show added successfully.",
      showsCreated: showsToCreate.length,
    });
  } catch (error) {
    console.error("Adding show failed:", error.code || error.message);
    return res.status(error.response?.status || 500).json({
      success: false,
      message: error.response?.data?.status_message || "Failed to add show.",
    });
  }
};

import type { Post } from "../model";

export function rankFeedPosts(posts: Post[]): Post[] {
  return [...posts].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
}

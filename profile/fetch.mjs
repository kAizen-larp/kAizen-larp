// Reads public GitHub data for the profile cards and saves it to profile/data/github.json.
// Needs GITHUB_TOKEN (the built-in Actions token is enough). Without it, exits quietly.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(await readFile(join(here, 'config.json'), 'utf8'));
const token = process.env.GITHUB_TOKEN;

if (!token) {
  console.log('No GITHUB_TOKEN set, so no real data was fetched. The cards will use sample data.');
  process.exit(0);
}

async function gql(query, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-cards' },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (!res.ok || json.errors || !json.data) throw new Error(`GitHub API error ${res.status}: ${JSON.stringify(json.errors || json.message || json)}`);
  return json.data;
}

const query = `
query($login: String!) {
  user(login: $login) {
    followers { totalCount }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
      totalCount
      nodes {
        stargazerCount
        languages(first: 20, orderBy: {field: SIZE, direction: DESC}) { edges { size node { name color } } }
      }
    }
    contributionsCollection {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}`;

const { user } = await gql(query, { login: config.username });
const c = user.contributionsCollection;
const days = c.contributionCalendar.weeks.flatMap(w => w.contributionDays.map(d => ({ date: d.date, count: d.contributionCount })));

const langs = {};
const colors = {};
let stars = 0;
for (const repo of user.repositories.nodes) {
  stars += repo.stargazerCount;
  for (const e of repo.languages.edges) {
    langs[e.node.name] = (langs[e.node.name] || 0) + e.size;
    colors[e.node.name] = e.node.color;
  }
}

const data = {
  fetchedAt: new Date().toISOString(),
  stats: {
    commits: c.totalCommitContributions,
    prs: c.totalPullRequestContributions,
    issues: c.totalIssueContributions,
    stars,
    repos: user.repositories.totalCount,
    followers: user.followers.totalCount,
  },
  totalContributions: c.contributionCalendar.totalContributions,
  days,
  languages: Object.entries(langs).sort((a, b) => b[1] - a[1]).map(([name, size]) => ({ name, size, color: colors[name] })),
};

await mkdir(join(here, 'data'), { recursive: true });
await writeFile(join(here, 'data', 'github.json'), JSON.stringify(data, null, 2));
console.log(`Saved data: ${data.totalContributions} contributions, ${data.stats.repos} repos.`);

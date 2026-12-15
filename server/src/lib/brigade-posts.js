function getPostsForCheckpoints(checkpoint) {
  const cp7Posts = [
    'CP7', 'CP7 Audit', 'CP7 Gate', 'CP7-gate',
    'REPAIR', 'REPAIR_Final',
    'EXT1', 'PIP2', 'PIP4', 'PIP9'
  ];
  const cp8Posts = [
    'CP8', 'CP8 Gate', 'CP8-gate',
    '360', 'ADAS', 'ADAS+RB', 'TEST TRACK', 'TRACK', 'WA', 'WT', 'CP8 Touch Up'
  ];
  const pipPosts = [
    'EXT1', 'PIP1', 'PIP2', 'PIP4', 'PIP5', 'PIP6', 'PIP8', 'PIP9'
  ];
  const tlPosts = [
    '360', 'ADAS', 'ADAS+RB', 'TEST TRACK', 'TRACK', 'WA', 'WT', 'CP8 Touch Up'
  ];

  if (!checkpoint || checkpoint === 'ALL') {
    return [...new Set([...cp7Posts, ...cp8Posts, ...pipPosts])];
  }

  const cps = checkpoint.split(',').map(c => c.trim()).filter(Boolean);
  let postList = [];
  for (const cp of cps) {
    if (cp === 'CP7') postList.push(...cp7Posts);
    else if (cp === 'CP8') postList.push(...cp8Posts);
    else if (cp === 'PIP') postList.push(...pipPosts);
    else if (cp === 'TL') postList.push(...tlPosts);
  }
  return [...new Set(postList)];
}

module.exports = { getPostsForCheckpoints };

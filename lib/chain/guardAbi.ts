// limitsOf from contracts/out/RebalanceGuard.sol/RebalanceGuard.json
export const guardAbi = [
  {
    "type": "function",
    "name": "limitsOf",
    "inputs": [
      {
        "name": "wallet",
        "type": "address",
        "internalType": "address"
      }
    ],
    "outputs": [
      {
        "name": "maxNotionalPerDay",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "maxSwapsPerDay",
        "type": "uint16",
        "internalType": "uint16"
      },
      {
        "name": "usedNotionalToday",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "swapsToday",
        "type": "uint16",
        "internalType": "uint16"
      },
      {
        "name": "pendingMaxNotional",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "pendingMaxSwaps",
        "type": "uint16",
        "internalType": "uint16"
      },
      {
        "name": "pendingEffectiveAt",
        "type": "uint64",
        "internalType": "uint64"
      }
    ],
    "stateMutability": "view"
  }
] as const;

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title BLOCKWARDEN Rune sale
/// @notice Sells allocations of a Bitcoin Rune at a fixed ETH price. Each allocation records the
///         buyer's Bitcoin (Taproot) address. After the Rune is etched and sent on Bitcoin, the owner
///         settles each allocation by writing the Bitcoin txid here, so every delivery can be checked.
///         If the sale is cancelled, buyers take their ETH back.
contract RuneSale {
    struct Allocation {
        address buyer;
        uint96 units;
        bool refunded;
        bytes32 settleTxid; // Bitcoin txid that delivered the Runes (0 = not settled yet)
        string btcAddress;
    }

    address public owner;
    string public runeName;        // e.g. "BLOCK•WARDEN"
    uint256 public immutable priceWei;     // price of one unit, in wei
    uint256 public immutable runesPerUnit; // Runes delivered per unit (display + settlement)
    uint256 public immutable maxUnits;     // units for sale
    uint256 public immutable maxPerWallet; // units per buyer address
    uint64 public immutable startTime;
    uint64 public immutable endTime;
    string public btcPrefix;       // "bc1p" on mainnet, "tb1p" on testnet

    uint256 public unitsSold;
    bool public closed;     // owner ended the sale early or after endTime -> funds withdrawable
    bool public cancelled;  // sale cancelled -> buyers refund
    Allocation[] internal _allocs;
    mapping(address => uint256) public unitsOf;
    mapping(address => uint256[]) internal _idsOf;

    event Bought(uint256 indexed id, address indexed buyer, uint256 units, uint256 paid, string btcAddress);
    event AddressUpdated(uint256 indexed id, string btcAddress);
    event Settled(uint256 indexed id, bytes32 btcTxid);
    event Refunded(uint256 indexed id, address indexed buyer, uint256 amount);
    event Closed();
    event Cancelled();
    event Withdrawn(address to, uint256 amount);
    event OwnershipTransferred(address indexed from, address indexed to);

    error NotOwner();
    error SaleNotOpen();
    error BadAmount();
    error SoldOut();
    error WalletLimit();
    error BadBtcAddress();
    error NotBuyer();
    error AlreadySettled();
    error NotCancelled();
    error AlreadyRefunded();
    error NotClosed();
    error TransferFailed();
    error BadConfig();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(
        string memory runeName_,
        uint256 priceWei_,
        uint256 runesPerUnit_,
        uint256 maxUnits_,
        uint256 maxPerWallet_,
        uint64 startTime_,
        uint64 endTime_,
        string memory btcPrefix_
    ) {
        if (priceWei_ == 0 || maxUnits_ == 0 || maxPerWallet_ == 0 || endTime_ <= startTime_ || bytes(btcPrefix_).length == 0) {
            revert BadConfig();
        }
        owner = msg.sender;
        runeName = runeName_;
        priceWei = priceWei_;
        runesPerUnit = runesPerUnit_;
        maxUnits = maxUnits_;
        maxPerWallet = maxPerWallet_;
        startTime = startTime_;
        endTime = endTime_;
        btcPrefix = btcPrefix_;
        emit OwnershipTransferred(address(0), msg.sender);
    }

    // ------------------------------------------------------------------ buying

    function isOpen() public view returns (bool) {
        return !closed && !cancelled && block.timestamp >= startTime && block.timestamp < endTime && unitsSold < maxUnits;
    }

    function buy(uint256 units, string calldata btcAddress) external payable returns (uint256 id) {
        if (!isOpen()) revert SaleNotOpen();
        if (units == 0 || msg.value != units * priceWei) revert BadAmount();
        if (unitsSold + units > maxUnits) revert SoldOut();
        if (unitsOf[msg.sender] + units > maxPerWallet) revert WalletLimit();
        _checkBtc(btcAddress);

        unitsSold += units;
        unitsOf[msg.sender] += units;
        id = _allocs.length;
        _allocs.push(Allocation({buyer: msg.sender, units: uint96(units), refunded: false, settleTxid: bytes32(0), btcAddress: btcAddress}));
        _idsOf[msg.sender].push(id);
        emit Bought(id, msg.sender, units, msg.value, btcAddress);
    }

    /// @notice Buyer can fix their Bitcoin address until the allocation is settled.
    function updateBtcAddress(uint256 id, string calldata btcAddress) external {
        Allocation storage a = _allocs[id];
        if (a.buyer != msg.sender) revert NotBuyer();
        if (a.settleTxid != bytes32(0)) revert AlreadySettled();
        _checkBtc(btcAddress);
        a.btcAddress = btcAddress;
        emit AddressUpdated(id, btcAddress);
    }

    function _checkBtc(string calldata s) internal view {
        bytes memory b = bytes(s);
        bytes memory p = bytes(btcPrefix);
        // Taproot bech32m addresses are 62 chars; allow a small range for other networks.
        if (b.length < 42 || b.length > 90) revert BadBtcAddress();
        for (uint256 i = 0; i < p.length; i++) {
            if (b[i] != p[i]) revert BadBtcAddress();
        }
        for (uint256 i = 0; i < b.length; i++) {
            bytes1 c = b[i];
            bool ok = (c >= 0x30 && c <= 0x39) || (c >= 0x61 && c <= 0x7a); // 0-9 a-z
            if (!ok) revert BadBtcAddress();
        }
    }

    // ------------------------------------------------------------------ owner

    function close() external onlyOwner {
        if (cancelled) revert SaleNotOpen();
        closed = true;
        emit Closed();
    }

    function cancel() external onlyOwner {
        if (closed) revert NotClosed();
        cancelled = true;
        emit Cancelled();
    }

    /// @notice Owner records the Bitcoin transaction that delivered the Runes for these allocations.
    function settle(uint256[] calldata ids, bytes32 btcTxid) external onlyOwner {
        if (btcTxid == bytes32(0) || cancelled) revert BadAmount();
        for (uint256 i = 0; i < ids.length; i++) {
            Allocation storage a = _allocs[ids[i]];
            if (a.settleTxid != bytes32(0)) revert AlreadySettled();
            a.settleTxid = btcTxid;
            emit Settled(ids[i], btcTxid);
        }
    }

    /// @notice Proceeds can leave only after the sale is closed (by owner) or its time ran out.
    function withdraw(address payable to) external onlyOwner {
        if (cancelled) revert NotClosed();
        if (!closed && block.timestamp < endTime && unitsSold < maxUnits) revert NotClosed();
        closed = true; // once funds leave, the sale can no longer be cancelled
        uint256 amount = address(this).balance;
        emit Withdrawn(to, amount);
        (bool ok, ) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    function transferOwnership(address to) external onlyOwner {
        emit OwnershipTransferred(owner, to);
        owner = to;
    }

    // ------------------------------------------------------------------ refunds

    function refund(uint256 id) external {
        if (!cancelled) revert NotCancelled();
        Allocation storage a = _allocs[id];
        if (a.buyer != msg.sender) revert NotBuyer();
        if (a.refunded) revert AlreadyRefunded();
        a.refunded = true;
        uint256 amount = uint256(a.units) * priceWei;
        emit Refunded(id, msg.sender, amount);
        (bool ok, ) = payable(msg.sender).call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    // ------------------------------------------------------------------ views

    function allocationCount() external view returns (uint256) {
        return _allocs.length;
    }

    function allocation(uint256 id) external view returns (Allocation memory) {
        return _allocs[id];
    }

    function allocationsOf(address who) external view returns (uint256[] memory) {
        return _idsOf[who];
    }

    /// @notice Page through allocations (for the settlement list and the altar draw).
    function allocations(uint256 from, uint256 count) external view returns (Allocation[] memory out) {
        uint256 n = _allocs.length;
        if (from >= n) return new Allocation[](0);
        uint256 end = from + count > n ? n : from + count;
        out = new Allocation[](end - from);
        for (uint256 i = from; i < end; i++) out[i - from] = _allocs[i];
    }
}

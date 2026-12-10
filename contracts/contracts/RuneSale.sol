// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title BLOCKWARDEN Rune sale
/// @notice Sells allocations of a Bitcoin Rune at a fixed ETH price. Each allocation records the
///         buyer's Bitcoin Taproot address. After the sale ends, the Rune is etched and sent on
///         Bitcoin, and the owner settles each allocation by writing that Bitcoin txid here.
///
///         Buyer protections:
///         - addresses can only be changed while the sale is open, so they are frozen before delivery;
///         - if the owner cancels, every unsettled allocation is refundable;
///         - if the owner never withdraws, unsettled allocations become refundable RESCUE_DELAY after the end.
contract RuneSale {
    struct Allocation {
        address buyer;
        uint96 units;
        bool refunded;
        bytes32 settleTxid; // Bitcoin txid that delivered the Runes (0 = not settled yet)
        string btcAddress;
    }

    uint256 public constant RESCUE_DELAY = 30 days;
    uint256 public constant TAPROOT_LEN = 62;
    bytes32 private constant MAINNET = keccak256("bc1p");
    bytes32 private constant TESTNET = keccak256("tb1p");

    address public owner;
    address public pendingOwner;
    string public runeName;                 // e.g. "BLOCK•WARDEN"
    uint256 public immutable priceWei;      // price of one unit, in wei
    uint256 public immutable runesPerUnit;  // Runes delivered per unit
    uint256 public immutable maxUnits;      // units for sale
    uint256 public immutable maxPerWallet;  // units per buyer address
    uint64 public immutable startTime;
    uint64 public immutable endTime;
    string public btcPrefix;                // "bc1p" on mainnet, "tb1p" on testnet

    uint256 public unitsSold;
    bool public closed;     // owner ended the sale
    bool public cancelled;  // sale cancelled -> refunds
    bool public withdrawn;  // proceeds were withdrawn at least once
    uint256 public settledCount; // allocations delivered so far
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
    event OwnershipTransferStarted(address indexed from, address indexed to);
    event OwnershipTransferred(address indexed from, address indexed to);

    error NotOwner();
    error SaleNotOpen();
    error SaleNotOver();
    error BadAmount();
    error SoldOut();
    error WalletLimit();
    error BadBtcAddress();
    error NotBuyer();
    error AlreadySettled();
    error NotRefundable();
    error AlreadyRefunded();
    error NotClosed();
    error TransferFailed();
    error BadConfig();
    error BadTxid();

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
        bytes32 p = keccak256(bytes(btcPrefix_));
        if (
            priceWei_ == 0 || runesPerUnit_ == 0 || maxUnits_ == 0 || maxPerWallet_ == 0 ||
            endTime_ <= startTime_ || bytes(runeName_).length == 0 || (p != MAINNET && p != TESTNET) ||
            maxUnits_ > type(uint96).max
        ) revert BadConfig();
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

    // ------------------------------------------------------------------ state

    function isOpen() public view returns (bool) {
        return !closed && !cancelled && block.timestamp >= startTime && block.timestamp < endTime && unitsSold < maxUnits;
    }

    /// @notice True once nobody can buy anymore (closed, time is up or sold out) and it wasn't cancelled.
    function isOver() public view returns (bool) {
        return !cancelled && (closed || block.timestamp >= endTime || unitsSold >= maxUnits);
    }

    /// @notice Whether allocation `id` can be refunded right now.
    function canRefund(uint256 id) public view returns (bool) {
        Allocation storage a = _allocs[id];
        if (a.refunded || a.settleTxid != bytes32(0)) return false;
        if (cancelled) return true;
        return !withdrawn && block.timestamp >= uint256(endTime) + RESCUE_DELAY;
    }

    // ------------------------------------------------------------------ buying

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

    /// @notice Buyer can fix their Bitcoin address while the sale is open. It is frozen afterwards,
    ///         so the address the Runes are sent to is the one on record.
    function updateBtcAddress(uint256 id, string calldata btcAddress) external {
        Allocation storage a = _allocs[id];
        if (a.buyer != msg.sender) revert NotBuyer();
        if (!isOpen()) revert SaleNotOpen();
        _checkBtc(btcAddress);
        a.btcAddress = btcAddress;
        emit AddressUpdated(id, btcAddress);
    }

    /// @dev Taproot shape check: exact prefix, exactly 62 chars, bech32 data charset.
    ///      The bech32m checksum is verified by the web app before sending.
    function _checkBtc(string calldata s) internal view {
        bytes memory b = bytes(s);
        bytes memory p = bytes(btcPrefix);
        if (b.length != TAPROOT_LEN) revert BadBtcAddress();
        for (uint256 i = 0; i < p.length; i++) {
            if (b[i] != p[i]) revert BadBtcAddress();
        }
        for (uint256 i = 3; i < b.length; i++) {      // after "bc1"/"tb1"
            if (!_isBech32(b[i])) revert BadBtcAddress();
        }
    }

    function _isBech32(bytes1 c) internal pure returns (bool) {
        // charset "qpzry9x8gf2tvdw0s3jn54khce6mua7l": digits except 1, lowercase except b i o
        if (c >= 0x30 && c <= 0x39) return c != 0x31;
        if (c >= 0x61 && c <= 0x7a) return c != 0x62 && c != 0x69 && c != 0x6f;
        return false;
    }

    // ------------------------------------------------------------------ owner

    function close() external onlyOwner {
        if (cancelled) revert SaleNotOpen();
        closed = true;
        emit Closed();
    }

    /// @notice Cancel before anything is delivered or withdrawn. Every allocation becomes refundable.
    function cancel() external onlyOwner {
        if (withdrawn || cancelled || settledCount > 0) revert NotClosed();
        cancelled = true;
        emit Cancelled();
    }

    /// @notice After the sale is over, record the Bitcoin transaction that delivered the Runes.
    function settle(uint256[] calldata ids, bytes32 btcTxid) external onlyOwner {
        if (!isOver()) revert SaleNotOver();
        if (btcTxid == bytes32(0)) revert BadTxid();
        for (uint256 i = 0; i < ids.length; i++) {
            Allocation storage a = _allocs[ids[i]];
            if (a.settleTxid != bytes32(0)) revert AlreadySettled();
            if (a.refunded) revert AlreadyRefunded();
            a.settleTxid = btcTxid;
            emit Settled(ids[i], btcTxid);
        }
        settledCount += ids.length;
    }

    /// @notice Proceeds leave only once the sale is over and not cancelled.
    function withdraw(address payable to) external onlyOwner {
        if (!isOver()) revert NotClosed();
        if (to == address(0)) revert BadConfig();
        withdrawn = true;
        uint256 amount = address(this).balance;
        emit Withdrawn(to, amount);
        (bool ok, ) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    /// @notice Two-step ownership transfer: the new owner must accept.
    function transferOwnership(address to) external onlyOwner {
        if (to == address(0)) revert BadConfig();
        pendingOwner = to;
        emit OwnershipTransferStarted(owner, to);
    }

    function acceptOwnership() external {
        if (msg.sender != pendingOwner) revert NotOwner();
        emit OwnershipTransferred(owner, msg.sender);
        owner = msg.sender;
        pendingOwner = address(0);
    }

    // ------------------------------------------------------------------ refunds

    function refund(uint256 id) external {
        Allocation storage a = _allocs[id];
        if (a.buyer != msg.sender) revert NotBuyer();
        if (a.refunded) revert AlreadyRefunded();
        if (!canRefund(id)) revert NotRefundable();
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

    /// @notice Page through allocations (settlement list, CSV, altar draw).
    function allocations(uint256 from, uint256 count) external view returns (Allocation[] memory out) {
        uint256 n = _allocs.length;
        if (from >= n) return new Allocation[](0);
        uint256 end = from + count > n ? n : from + count;
        out = new Allocation[](end - from);
        for (uint256 i = from; i < end; i++) out[i - from] = _allocs[i];
    }
}

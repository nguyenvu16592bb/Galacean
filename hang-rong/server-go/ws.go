package main

// ws.go — WebSocket tối giản, CHỈ dùng stdlib (net/http + crypto/sha1).
// Không dùng gorilla/websocket hay x/net để `go build` chạy được offline.
// Hỗ trợ đủ cho client trình duyệt: handshake RFC 6455, frame text (có mask),
// ping -> pong, close, continuation. Message nhị phân được đọc rồi bỏ qua.
//
// Tuân thủ RFC 6455 (S-P2-6): từ chối frame RSV != 0, frame client không
// mask, opcode dành riêng, control frame phân mảnh/quá dài, continuation
// lạc; trả Close frame khi client gửi Close; lỗi giao thức thì gửi Close
// 1002 (1009 nếu message quá lớn) trước khi đóng. Mọi frame hợp lệ đều
// gọi onActivity để handler gia hạn read deadline (phát hiện client chết).

import (
	"bufio"
	"crypto/sha1"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

const wsGUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

const (
	opContinuation = 0x0
	opText         = 0x1
	opBinary       = 0x2
	opClose        = 0x8
	opPing         = 0x9
	opPong         = 0xA
)

// maxMessageBytes: message client gửi lớn hơn thì ngắt kết nối (chống spam).
const maxMessageBytes = 64 * 1024

// maxFramesPerMessage: số frame tối đa trong 1 message (chống OOM qua
// frame phân mảnh: mỗi frame nhỏ nhưng nối lại thành message khổng lồ).
const maxFramesPerMessage = 16

// protoError là lỗi giao thức RFC 6455 kèm mã Close để trả cho client.
type protoError struct {
	code int
	msg  string
}

func (e *protoError) Error() string { return e.msg }

// WSConn là một kết nối WebSocket đã upgrade xong.
type WSConn struct {
	conn       net.Conn
	reader     *bufio.Reader
	wmu        sync.Mutex // khóa ghi: chỉ 1 goroutine ghi tại 1 thời điểm
	closed     bool
	closeSent  bool
	cmu        sync.Mutex
	onActivity func() // gọi sau mỗi frame hợp lệ (kể cả pong)
}

// UpgradeWebSocket kiểm tra header rồi hijack kết nối HTTP thành WebSocket.
// Trả về lỗi thì handler cứ ghi HTTP error bình thường (chưa hijack).
func UpgradeWebSocket(w http.ResponseWriter, r *http.Request) (*WSConn, error) {
	if !strings.EqualFold(r.Header.Get("Upgrade"), "websocket") ||
		!strings.Contains(strings.ToLower(r.Header.Get("Connection")), "upgrade") {
		return nil, errors.New("không phải yêu cầu WebSocket (thiếu header Upgrade)")
	}
	key := strings.TrimSpace(r.Header.Get("Sec-WebSocket-Key"))
	if key == "" {
		return nil, errors.New("thiếu Sec-WebSocket-Key")
	}
	// Sec-WebSocket-Version 13 là bản duy nhất trình duyệt hiện nay dùng.
	if v := strings.TrimSpace(r.Header.Get("Sec-WebSocket-Version")); v != "" && v != "13" {
		return nil, fmt.Errorf("Sec-WebSocket-Version không hỗ trợ: %s", v)
	}
	h := sha1.Sum([]byte(key + wsGUID))
	accept := base64.StdEncoding.EncodeToString(h[:])

	hj, ok := w.(http.Hijacker)
	if !ok {
		return nil, errors.New("HTTP server không hỗ trợ Hijack")
	}
	nc, buf, err := hj.Hijack()
	if err != nil {
		return nil, fmt.Errorf("hijack thất bại: %w", err)
	}
	// Trả 101 Switching Protocols (ghi thẳng xuống socket đã hijack),
	// với deadline ghi ngắn riêng cho handshake.
	_ = nc.SetWriteDeadline(time.Now().Add(5 * time.Second))
	resp := "HTTP/1.1 101 Switching Protocols\r\n" +
		"Upgrade: websocket\r\n" +
		"Connection: Upgrade\r\n" +
		"Sec-WebSocket-Accept: " + accept + "\r\n\r\n"
	if _, err := buf.WriteString(resp); err != nil {
		nc.Close()
		return nil, err
	}
	if err := buf.Flush(); err != nil {
		nc.Close()
		return nil, err
	}
	// Xóa mọi deadline HTTP còn sót sau hijack (Read/Write timeout của
	// http.Server không được giết WebSocket); handler tự đặt read
	// deadline theo pong timeout, writeFrame tự đặt deadline ghi.
	_ = nc.SetDeadline(time.Time{})
	// Dùng buf.Reader của hijack (có thể đã chứa byte client gửi sớm),
	// không tạo reader mới kẻo mất dữ liệu đã đệm.
	return &WSConn{conn: nc, reader: buf.Reader}, nil
}

// SetActivityCallback đăng ký hàm gọi sau mỗi frame hợp lệ nhận được.
func (c *WSConn) SetActivityCallback(fn func()) { c.onActivity = fn }

// SetReadDeadline đặt deadline đọc (handler gia hạn theo hoạt động).
func (c *WSConn) SetReadDeadline(t time.Time) { _ = c.conn.SetReadDeadline(t) }

// Close đóng socket (an toàn khi gọi nhiều lần).
func (c *WSConn) Close() {
	c.cmu.Lock()
	if c.closed {
		c.cmu.Unlock()
		return
	}
	c.closed = true
	c.cmu.Unlock()
	c.conn.Close()
}

// writeFrame ghi 1 frame (server -> client: KHÔNG mask, theo RFC 6455).
func (c *WSConn) writeFrame(opcode byte, payload []byte) error {
	c.wmu.Lock()
	defer c.wmu.Unlock()
	c.cmu.Lock()
	closed := c.closed
	c.cmu.Unlock()
	if closed {
		return errors.New("kết nối đã đóng")
	}
	// Deadline ghi 10s để 1 client chậm không kẹt writePump mãi.
	_ = c.conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
	header := []byte{0x80 | opcode} // FIN=1
	n := len(payload)
	switch {
	case n < 126:
		header = append(header, byte(n))
	case n <= 0xFFFF:
		header = append(header, 126, byte(n>>8), byte(n))
	default:
		header = append(header, 127,
			byte(n>>56), byte(n>>48), byte(n>>40), byte(n>>32),
			byte(n>>24), byte(n>>16), byte(n>>8), byte(n))
	}
	if _, err := c.conn.Write(header); err != nil {
		return err
	}
	if n > 0 {
		if _, err := c.conn.Write(payload); err != nil {
			return err
		}
	}
	return nil
}

// WriteText gửi 1 message text.
func (c *WSConn) WriteText(payload []byte) error { return c.writeFrame(opText, payload) }

// WritePing gửi ping (trình duyệt tự trả pong).
func (c *WSConn) WritePing() error { return c.writeFrame(opPing, nil) }

// WriteClose gửi Close frame (tối đa 1 lần) với mã + lý do.
func (c *WSConn) WriteClose(code int, reason string) error {
	c.cmu.Lock()
	if c.closeSent || c.closed {
		c.cmu.Unlock()
		return errors.New("close đã gửi hoặc kết nối đã đóng")
	}
	c.closeSent = true
	c.cmu.Unlock()
	payload := []byte{byte(code >> 8), byte(code)}
	if len(reason) > 123 {
		reason = reason[:123]
	}
	payload = append(payload, reason...)
	return c.writeFrame(opClose, payload)
}

// writeClosePayload trả Close frame nguyên payload của client (echo).
func (c *WSConn) writeClosePayload(payload []byte) {
	c.cmu.Lock()
	if c.closeSent || c.closed {
		c.cmu.Unlock()
		return
	}
	c.closeSent = true
	c.cmu.Unlock()
	_ = c.writeFrame(opClose, payload)
}

// ReadMessage đọc 1 message text hoàn chỉnh (nối continuation nếu có).
// Trả (nil, io.EOF) khi client đóng kết nối hoặc gửi frame Close
// (đã trả Close frame đáp lại theo RFC 6455).
func (c *WSConn) ReadMessage() ([]byte, error) {
	var msg []byte
	var msgOp byte
	fragmented := false
	frames := 0
	for {
		fin, op, payload, err := c.readFrame()
		if err != nil {
			var pe *protoError
			if errors.As(err, &pe) {
				_ = c.WriteClose(pe.code, pe.msg)
			}
			return nil, err
		}
		switch op {
		case opPing:
			_ = c.writeFrame(opPong, payload)
		case opPong:
			// Chỉ cần ghi nhận hoạt động (readFrame đã gọi onActivity).
		case opClose:
			if len(payload) == 1 {
				_ = c.WriteClose(1002, "close payload sai")
				return nil, &protoError{code: 1002, msg: "close payload 1 byte"}
			}
			c.writeClosePayload(payload)
			return nil, io.EOF
		case opContinuation:
			if !fragmented {
				_ = c.WriteClose(1002, "continuation lạc")
				return nil, &protoError{code: 1002, msg: "continuation không có frame đầu"}
			}
			frames++
			if frames > maxFramesPerMessage {
				_ = c.WriteClose(1009, "quá nhiều frame")
				return nil, &protoError{code: 1009, msg: "quá nhiều frame trong 1 message"}
			}
			msg = append(msg, payload...)
			if len(msg) > maxMessageBytes {
				_ = c.WriteClose(1009, "message quá lớn")
				return nil, &protoError{code: 1009, msg: "message vượt quá 64KB"}
			}
			if fin {
				if msgOp == opBinary {
					msg, fragmented, frames = nil, false, 0
					continue // message nhị phân: đọc rồi bỏ
				}
				return msg, nil
			}
		case opText, opBinary:
			if fragmented {
				_ = c.WriteClose(1002, "message mới khi chưa xong message cũ")
				return nil, &protoError{code: 1002, msg: "data frame trong lúc phân mảnh"}
			}
			frames = 1
			if fin {
				if op == opBinary {
					continue
				}
				return payload, nil
			}
			fragmented = true
			msgOp = op
			msg = append(msg[:0], payload...)
		}
	}
}

// readFrame đọc đúng 1 frame, kiểm tra chặt RFC 6455 phía client:
// RSV phải 0, client bắt buộc mask, opcode không dành riêng,
// control frame không phân mảnh và payload <= 125 byte.
func (c *WSConn) readFrame() (fin bool, op byte, payload []byte, err error) {
	b0, err := c.reader.ReadByte()
	if err != nil {
		return false, 0, nil, err
	}
	b1, err := c.reader.ReadByte()
	if err != nil {
		return false, 0, nil, err
	}
	if b0&0x70 != 0 {
		return false, 0, nil, &protoError{code: 1002, msg: "RSV khác 0"}
	}
	fin = b0&0x80 != 0
	op = b0 & 0x0F
	switch op {
	case opContinuation, opText, opBinary, opClose, opPing, opPong:
	default:
		return false, 0, nil, &protoError{code: 1002, msg: "opcode dành riêng"}
	}
	if op >= opClose && !fin {
		return false, 0, nil, &protoError{code: 1002, msg: "control frame phân mảnh"}
	}
	masked := b1&0x80 != 0
	if !masked {
		return false, 0, nil, &protoError{code: 1002, msg: "frame client không mask"}
	}
	length := int64(b1 & 0x7F)
	if length == 126 {
		var ext [2]byte
		if _, err := io.ReadFull(c.reader, ext[:]); err != nil {
			return false, 0, nil, err
		}
		length = int64(ext[0])<<8 | int64(ext[1])
	} else if length == 127 {
		var ext [8]byte
		if _, err := io.ReadFull(c.reader, ext[:]); err != nil {
			return false, 0, nil, err
		}
		length = 0
		for _, b := range ext {
			length = length<<8 | int64(b)
		}
		if length < 0 {
			return false, 0, nil, &protoError{code: 1002, msg: "độ dài frame âm"}
		}
	}
	if op >= opClose && length > 125 {
		return false, 0, nil, &protoError{code: 1002, msg: "control frame quá dài"}
	}
	if length > maxMessageBytes {
		return false, 0, nil, &protoError{code: 1009, msg: "frame vượt quá 64KB"}
	}
	var maskKey [4]byte
	if _, err := io.ReadFull(c.reader, maskKey[:]); err != nil {
		return false, 0, nil, err
	}
	data := make([]byte, length)
	if length > 0 {
		if _, err := io.ReadFull(c.reader, data); err != nil {
			return false, 0, nil, err
		}
		for i := range data {
			data[i] ^= maskKey[i%4]
		}
	}
	if c.onActivity != nil {
		c.onActivity()
	}
	return fin, op, data, nil
}

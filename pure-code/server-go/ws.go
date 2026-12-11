package main

// ws.go — WebSocket tối giản, CHỈ dùng stdlib (net/http + crypto/sha1).
// Không dùng gorilla/websocket hay x/net để `go build` chạy được offline.
// Hỗ trợ đủ cho client trình duyệt: handshake RFC 6455, frame text (có mask),
// ping -> pong, close, continuation. Message nhị phân được đọc rồi bỏ qua.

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

// WSConn là một kết nối WebSocket đã upgrade xong.
type WSConn struct {
	conn   net.Conn
	reader *bufio.Reader
	wmu    sync.Mutex // khóa ghi: chỉ 1 goroutine ghi tại 1 thời điểm
	closed bool
	cmu    sync.Mutex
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
	// Trả 101 Switching Protocols (ghi thẳng xuống socket đã hijack).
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
	return &WSConn{conn: nc, reader: bufio.NewReader(nc)}, nil
}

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
	// Deadline ghi 10s để 1 client chậm không kẹt hub mãi.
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

// ReadMessage đọc 1 message text hoàn chỉnh (nối continuation nếu có).
// Trả (nil, io.EOF) khi client đóng kết nối hoặc gửi frame Close.
func (c *WSConn) ReadMessage() ([]byte, error) {
	var msg []byte
	for {
		opcode, payload, err := c.readFrame()
		if err != nil {
			return nil, err
		}
		switch opcode {
		case opText, opContinuation:
			msg = append(msg, payload...)
			if len(msg) > maxMessageBytes {
				return nil, errors.New("message vượt quá 64KB")
			}
			// Frame cuối của message: bit FIN nằm trong opcode trả về của readFrame
			// (readFrame đã gộp: nó trả opcode gốc và chỉ trả khi FIN=1).
			return msg, nil
		case opBinary:
			// Message nhị phân: đọc rồi bỏ (client Galacean chỉ gửi text).
			continue
		case opPing:
			_ = c.writeFrame(opPong, payload)
			continue
		case opPong:
			continue
		case opClose:
			return nil, io.EOF
		default:
			// Opcode lạ -> bỏ qua frame.
			continue
		}
	}
}

// readFrame đọc 1 frame, trả về (opcode, payload). Chỉ trả khi FIN=1;
// frame chưa FIN sẽ được đọc tiếp trong cùng lần gọi (nối vào payload).
func (c *WSConn) readFrame() (byte, []byte, error) {
	var opcode byte
	var payload []byte
	first := true
	for {
		b0, err := c.reader.ReadByte()
		if err != nil {
			return 0, nil, err
		}
		b1, err := c.reader.ReadByte()
		if err != nil {
			return 0, nil, err
		}
		fin := b0&0x80 != 0
		op := b0 & 0x0F
		masked := b1&0x80 != 0
		length := int64(b1 & 0x7F)
		if length == 126 {
			var ext [2]byte
			if _, err := io.ReadFull(c.reader, ext[:]); err != nil {
				return 0, nil, err
			}
			length = int64(ext[0])<<8 | int64(ext[1])
		} else if length == 127 {
			var ext [8]byte
			if _, err := io.ReadFull(c.reader, ext[:]); err != nil {
				return 0, nil, err
			}
			length = 0
			for _, b := range ext {
				length = length<<8 | int64(b)
			}
			if length < 0 {
				return 0, nil, errors.New("độ dài frame âm")
			}
		}
		if length > maxMessageBytes {
			return 0, nil, errors.New("frame vượt quá 64KB")
		}
		var maskKey [4]byte
		if masked {
			if _, err := io.ReadFull(c.reader, maskKey[:]); err != nil {
				return 0, nil, err
			}
		}
		data := make([]byte, length)
		if length > 0 {
			if _, err := io.ReadFull(c.reader, data); err != nil {
				return 0, nil, err
			}
			if masked {
				for i := range data {
					data[i] ^= maskKey[i%4]
				}
			}
		}
		if first {
			opcode = op
			first = false
		}
		payload = append(payload, data...)
		if fin {
			return opcode, payload, nil
		}
		// Chưa FIN: đọc tiếp frame continuation.
	}
}
